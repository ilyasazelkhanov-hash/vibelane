// Row-level security for Supabase / Postgres: what the migrations say, and (only with consent)
// a read-only probe with the project's public key.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pick } from '../i18n.js';
import type { Fetcher } from '../net.js';
import { readPolicies, type TableRls } from './policies.js';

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

/** What the SQL migrations say about each public table and view; null when there are no migrations. */
export function rlsFromMigrations(dir: string): TableRls[] | null {
  const files = sqlFiles(dir);
  return files.length ? readPolicies(files.map((f) => readFileSync(f, 'utf8'))) : null;
}

/** Lines for the report: every open door on its own line, otherwise one line about the table. */
export function describeTable(t: TableRls): string[] {
  if (t.problems.length || t.notes.length) return [...t.problems, ...t.notes];
  if (t.kind === 'view')
    return [
      pick(`${t.table}: представление, правил не обходит`, `${t.table}: a view, no way round`),
    ];
  if (!t.policies)
    return [
      pick(
        `${t.table}: RLS включён, правил нет — через API данных не видно никому`,
        `${t.table}: RLS on, no policies, nobody can reach it through the API`,
      ),
    ];
  return [
    pick(
      `${t.table}: RLS включён, правил: ${t.policies}, открытых для всех нет`,
      `${t.table}: RLS on, ${t.policies} policies, none open to everyone`,
    ),
  ];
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
