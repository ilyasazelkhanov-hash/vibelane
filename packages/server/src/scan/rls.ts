// Row-level security for Supabase / Postgres: what the migrations say, and (only with consent)
// a read-only probe with the project's public key.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pick } from '../i18n.js';
import type { Fetcher } from '../net.js';

export interface TableRls {
  table: string;
  rls: boolean;
  policies: number;
}

const ident = String.raw`(?:"?(?:public|[a-z_][a-z0-9_]*)"?\.)?"?([A-Za-z_][A-Za-z0-9_]*)"?`;
const CREATE = new RegExp(String.raw`create\s+table\s+(?:if\s+not\s+exists\s+)?${ident}`, 'gi');
const ENABLE = new RegExp(
  String.raw`alter\s+table\s+(?:only\s+)?(?:if\s+exists\s+)?${ident}\s+(enable|disable|force)\s+row\s+level\s+security`,
  'gi',
);
const POLICY = new RegExp(String.raw`create\s+policy\s+(?:"[^"]*"|\S+)\s+on\s+${ident}`, 'gi');
const SCHEMA_OF = /create\s+table\s+(?:if\s+not\s+exists\s+)?"?([a-z_][a-z0-9_]*)"?\./i;

function sqlFiles(dir: string): string[] {
  const out: string[] = [];
  for (const sub of [
    'supabase/migrations',
    'migrations',
    'db/migrations',
    'supabase',
    'db',
    'sql',
  ]) {
    const d = join(dir, sub);
    if (!existsSync(d)) continue;
    try {
      for (const f of readdirSync(d).sort()) if (f.endsWith('.sql')) out.push(join(d, f));
    } catch {
      // not a folder
    }
  }
  for (const f of ['schema.sql', 'supabase.sql'])
    if (existsSync(join(dir, f))) out.push(join(dir, f));
  return [...new Set(out)].slice(0, 200);
}

/** Reads SQL migrations in order. Tables outside the public schema (except none given) are ignored. */
export function rlsFromMigrations(dir: string): TableRls[] | null {
  const files = sqlFiles(dir);
  if (!files.length) return null;
  const tables = new Map<string, TableRls>();
  for (const f of files) {
    const sql = readFileSync(f, 'utf8')
      .replace(/--[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    for (const stmt of sql.split(';')) {
      const s = stmt.trim();
      CREATE.lastIndex = ENABLE.lastIndex = POLICY.lastIndex = 0;
      const c = CREATE.exec(s);
      if (c) {
        const schema = SCHEMA_OF.exec(s)?.[1]?.toLowerCase();
        if (!schema || schema === 'public')
          tables.set(c[1]!.toLowerCase(), { table: c[1]!.toLowerCase(), rls: false, policies: 0 });
        continue;
      }
      const e = ENABLE.exec(s);
      if (e) {
        const t = tables.get(e[1]!.toLowerCase());
        if (t) t.rls = e[2]!.toLowerCase() !== 'disable';
        continue;
      }
      const p = POLICY.exec(s);
      if (p) {
        const t = tables.get(p[1]!.toLowerCase());
        if (t) t.policies++;
      }
    }
  }
  return [...tables.values()];
}

export function describeTable(t: TableRls): string {
  if (!t.rls)
    return pick(
      `${t.table}: RLS выключен — таблицу может читать и менять любой`,
      `${t.table}: RLS off, anyone can read and change it`,
    );
  if (!t.policies)
    return pick(
      `${t.table}: RLS включён, правил нет — через API данных не видно никому`,
      `${t.table}: RLS on, no policies, nobody can reach it through the API`,
    );
  return pick(
    `${t.table}: RLS включён, правил: ${t.policies}`,
    `${t.table}: RLS on, ${t.policies} policies`,
  );
}

const URL_NAMES = [
  'SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'VITE_SUPABASE_URL',
  'PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_URL',
];
const KEY_RE =
  /^(?:NEXT_PUBLIC_|VITE_|PUBLIC_|EXPO_PUBLIC_)?SUPABASE_(?:ANON|PUBLISHABLE)(?:_DEFAULT)?_KEY$/;

/** Public Supabase settings from the environment or the project's .env files. Values never leave this module except in the probe request. */
export function publicSupabaseConfig(
  dir: string,
  env: NodeJS.ProcessEnv = process.env,
): { url?: string; key?: string } {
  const found: Record<string, string> = {};
  for (const [k, v] of Object.entries(env))
    if (v && (URL_NAMES.includes(k) || KEY_RE.test(k))) found[k] = v;
  for (const f of ['.env.local', '.env']) {
    const p = join(dir, f);
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*["']?([^"'\s#]+)/.exec(line);
      if (m && (URL_NAMES.includes(m[1]!) || KEY_RE.test(m[1]!)) && !(m[1]! in found))
        found[m[1]!] = m[2]!;
    }
  }
  return {
    url: URL_NAMES.map((n) => found[n]).find(Boolean),
    key: Object.entries(found).find(([k]) => KEY_RE.test(k))?.[1],
  };
}

export function isAdminKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  const part = key.split('.')[1];
  if (!part) return false;
  try {
    return /"role"\s*:\s*"service_role"/.test(
      Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
    );
  } catch {
    return false;
  }
}

export type ProbeResult = {
  table: string;
  result: 'readable' | 'no_rows' | 'protected' | 'missing' | 'error';
};

/** GET /rest/v1/<table>?select=*&limit=1 with the public key. Read-only, at most 20 tables. */
export async function probeTables(
  url: string,
  key: string,
  tables: string[],
  fetcher: Fetcher,
): Promise<ProbeResult[]> {
  const base = url.replace(/\/+$/, '');
  const out: ProbeResult[] = [];
  for (const table of tables.slice(0, 20)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(table)) continue;
    const headers: Record<string, string> = { apikey: key, accept: 'application/json' };
    if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`; // legacy anon JWT
    try {
      const res = await fetcher(`${base}/rest/v1/${table}?select=*&limit=1`, { headers });
      let rows: unknown = null;
      try {
        rows = JSON.parse(res.text);
      } catch {
        // not JSON
      }
      out.push({
        table,
        result:
          res.status === 200
            ? Array.isArray(rows) && rows.length
              ? 'readable'
              : 'no_rows'
            : res.status === 401 || res.status === 403
              ? 'protected'
              : res.status === 404
                ? 'missing'
                : 'error',
      });
    } catch {
      out.push({ table, result: 'error' });
    }
  }
  return out;
}
