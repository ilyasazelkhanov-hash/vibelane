import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as z from 'zod/v4';
import { VibeError } from '../errors.js';
import { run } from '../exec.js';
import { git, isGitRepo } from '../git.js';
import { pick } from '../i18n.js';
import { isOffline, safeFetch, type Fetcher } from '../net.js';
import { isDirectory, resolveInside } from '../paths.js';
import { scanBundles } from '../scan/bundle.js';
import { builtinCodeScan, semgrepScan } from '../scan/code.js';
import {
  describeTable,
  isAdminKey,
  probeTables,
  publicSupabaseConfig,
  rlsFromMigrations,
} from '../scan/rls.js';
import { record } from '../journal.js';
import { scanTree } from '../secrets.js';
import { defineTool } from '../tool.js';

type Severity = 'high' | 'medium' | 'low';
interface Finding {
  file: string;
  line: number;
  rule: string;
  severity: Severity;
  preview: string;
  can_reach_git: boolean;
}
interface CodeFinding {
  file: string;
  line: number;
  rule: string;
  severity: Severity;
  fix: string;
}
interface Deps {
  status: 'ok' | 'issues' | 'skipped' | 'error';
  source: string;
  counts: Record<string, number>;
  items: string[];
  note?: string;
}

/** The full result, used inside the server (deploy gate, CLI). The tool returns a compact form. */
export interface ScanOutput {
  verdict: 'ok' | 'issues' | 'blocked';
  secrets?: { files_scanned: number; findings: Finding[] };
  bundle?: { dirs: string[]; findings: Finding[] };
  code?: { engine: string; findings: CodeFinding[] };
  rls?: {
    status: 'ok' | 'issues' | 'skipped';
    source: string;
    tables: string[];
    /** The lines of `tables` that block publishing. */
    problems: string[];
  };
  dependencies?: Deps;
  next_step: string;
}

// Each part as a status and short lines, which keeps the schema small for the agent's context.
const section = z.object({
  status: z.enum(['ok', 'issues', 'skipped', 'error']),
  items: z.array(z.string()),
  note: z.string().optional(),
});
export const SCAN_SECTIONS = ['secrets', 'bundle', 'code', 'rls', 'dependencies'] as const;
const output = z.object({
  verdict: z.enum(['ok', 'issues', 'blocked']),
  parts: z.partialRecord(z.enum(SCAN_SECTIONS), section),
  next_step: z.string(),
});
type Section = z.infer<typeof section>;

const status = (items: { severity: Severity }[]): Section['status'] =>
  items.some((i) => i.severity !== 'low') ? 'issues' : 'ok';

/** Lines like "high src/app.js:12 aws-access-key AKIA…AB" or "medium src/x.js:3 unsafe-html: fix". */
export function compactScan(o: ScanOutput): z.infer<typeof output> {
  const where = (f: { severity: string; file: string; line: number; rule: string }) =>
    `${f.severity} ${f.file}:${f.line} ${f.rule}`;
  const parts: Partial<Record<(typeof SCAN_SECTIONS)[number], Section>> = {
    secrets: o.secrets && {
      status: status(o.secrets.findings),
      items: o.secrets.findings.map(
        (f) => `${where(f)} ${f.preview}${f.can_reach_git ? '' : ' (git-ignored)'}`,
      ),
      note: `${o.secrets.files_scanned} files`,
    },
    bundle: o.bundle && {
      status: o.bundle.dirs.length ? status(o.bundle.findings) : 'skipped',
      items: o.bundle.findings.map((f) => `${where(f)} ${f.preview}`),
      note: o.bundle.dirs.join(', ') || undefined,
    },
    code: o.code && {
      status: status(o.code.findings),
      items: o.code.findings.map((f) => `${where(f)}: ${f.fix}`),
      note: o.code.engine,
    },
    rls: o.rls && { status: o.rls.status, items: o.rls.tables, note: o.rls.source },
    dependencies: o.dependencies && {
      status: o.dependencies.status,
      items: o.dependencies.items,
      note:
        [
          o.dependencies.source,
          Object.entries(o.dependencies.counts)
            .filter(([, n]) => n)
            .map(([k, n]) => `${k} ${n}`)
            .join(', '),
          o.dependencies.note,
        ]
          .filter(Boolean)
          .join('; ') || undefined,
    },
  };
  for (const k of SCAN_SECTIONS) if (!parts[k]) delete parts[k];
  return { verdict: o.verdict, parts, next_step: o.next_step };
}

async function gitReach(root: string, files: string[]): Promise<Map<string, boolean>> {
  const reach = new Map(files.map((f) => [f, true]));
  if (files.length === 0 || !(await isGitRepo(root))) return reach;
  const batch = files.slice(0, 300);
  const ignored = new Set(
    (await git(root, ['check-ignore', '--', ...batch])).stdout
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const tracked = new Set(
    (await git(root, ['ls-files', '--', ...batch])).stdout
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  for (const f of batch) reach.set(f, tracked.has(f) || !ignored.has(f));
  return reach;
}

type NpmAudit = {
  metadata?: { vulnerabilities?: Record<string, number> };
  vulnerabilities?: Record<string, { severity?: string; fixAvailable?: unknown; via?: unknown[] }>;
  error?: { summary?: string };
};

async function npmAudit(dir: string): Promise<Deps> {
  const r = await run('npm', ['audit', '--json'], { cwd: dir, timeoutMs: 120_000 });
  let data: NpmAudit;
  try {
    data = JSON.parse(r.stdout) as NpmAudit;
  } catch {
    return {
      status: 'error',
      source: 'npm audit',
      counts: {},
      items: [],
      note: pick(
        'npm audit не смог выполниться (нужен интернет).',
        'npm audit could not run (it needs the internet).',
      ),
    };
  }
  if (data.error)
    return {
      status: 'error',
      source: 'npm audit',
      counts: {},
      items: [],
      note: data.error.summary,
    };
  const counts = { ...(data.metadata?.vulnerabilities ?? {}) };
  delete counts.total;
  const order = ['critical', 'high', 'moderate', 'low', 'info'];
  const items = Object.entries(data.vulnerabilities ?? {})
    .map(([name, v]) => {
      const via = (v.via ?? []).find(
        (x): x is { title: string } => typeof x === 'object' && x !== null && 'title' in x,
      );
      return {
        severity: v.severity ?? 'unknown',
        text: `${name} (${v.severity ?? 'unknown'}): ${via?.title ?? 'see npm audit'}${v.fixAvailable ? '' : ' — no fix yet'}`,
      };
    })
    .sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity))
    .slice(0, 25)
    .map((i) => i.text);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { status: total ? 'issues' : 'ok', source: 'npm audit', counts, items };
}

export async function osvPython(dir: string, fetcher: Fetcher): Promise<Deps> {
  const pins = readFileSync(join(dir, 'requirements.txt'), 'utf8')
    .split(/\r?\n/)
    .map((l) => /^\s*([A-Za-z0-9._-]+)\s*==\s*([A-Za-z0-9.+!_-]+)/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ name: m[1]!, version: m[2]! }));
  if (pins.length === 0) {
    return {
      status: 'skipped',
      source: 'OSV',
      counts: {},
      items: [],
      note: pick(
        'В requirements.txt нет версий вида пакет==версия.',
        'requirements.txt has no pinned versions (package==version).',
      ),
    };
  }
  const res = await fetcher('https://api.osv.dev/v1/querybatch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      queries: pins.map((p) => ({
        package: { name: p.name, ecosystem: 'PyPI' },
        version: p.version,
      })),
    }),
  });
  if (res.status !== 200)
    return {
      status: 'error',
      source: 'OSV',
      counts: {},
      items: [],
      note: `OSV HTTP ${res.status}`,
    };
  const data = JSON.parse(res.text) as { results?: { vulns?: { id: string }[] }[] };
  const items = (data.results ?? []).flatMap((r, i) =>
    (r.vulns ?? []).map((v) => `${pins[i]!.name}==${pins[i]!.version} (unknown): ${v.id}`),
  );
  return {
    status: items.length ? 'issues' : 'ok',
    source: 'OSV',
    counts: items.length ? { unknown: items.length } : {},
    items: items.slice(0, 25),
  };
}

async function scanDependencies(dir: string, fetcher: Fetcher): Promise<Deps> {
  if (isOffline())
    return {
      status: 'skipped',
      source: 'offline',
      counts: {},
      items: [],
      note: pick(
        'Режим без интернета: проверка пакетов пропущена.',
        'Offline mode: the package check was skipped.',
      ),
    };
  try {
    return await scanDependencyFiles(dir, fetcher);
  } catch (e) {
    // A dead or blocked service (OSV, npm registry) must not break the rest of the scan.
    const why = (e instanceof Error ? e.message : String(e)).slice(0, 200);
    return {
      status: 'error',
      source: 'dependencies',
      counts: {},
      items: [],
      note: pick(
        `Проверка пакетов не удалась: ${why}. Остальные проверки выполнены.`,
        `The package check failed: ${why}. The other checks ran.`,
      ),
    };
  }
}

async function scanDependencyFiles(dir: string, fetcher: Fetcher): Promise<Deps> {
  if (existsSync(join(dir, 'package-lock.json'))) return npmAudit(dir);
  if (existsSync(join(dir, 'requirements.txt'))) return osvPython(dir, fetcher);
  const other = ['pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'].find((f) =>
    existsSync(join(dir, f)),
  );
  return {
    status: 'skipped',
    source: other ?? 'none',
    counts: {},
    items: [],
    note: other
      ? pick(
          `Проверка зависимостей для ${other} появится позже. Пока запустите аудит вашего менеджера пакетов вручную.`,
          `Dependency checks for ${other} come later. For now run your package manager's audit by hand.`,
        )
      : pick(
          'Нет файла блокировки зависимостей (package-lock.json или requirements.txt).',
          'No dependency lock file (package-lock.json or requirements.txt).',
        ),
  };
}

export type ScanPart = 'secrets' | 'bundle' | 'code' | 'rls' | 'dependencies';
export const SCAN_PARTS: ScanPart[] = ['secrets', 'bundle', 'code', 'rls', 'dependencies'];

export interface ScanOptions {
  parts?: ScanPart[];
  /** Read-only request to the project's Supabase with its public key. Needs the person's consent. */
  rlsProbe?: boolean;
  fetcher?: Fetcher;
}

/** The whole scan; used by security_scan, the deploy gate and the CLI. */
export async function scanProject(
  root: string,
  dir: string,
  o: ScanOptions = {},
): Promise<ScanOutput> {
  const parts = o.parts ?? SCAN_PARTS;
  const fetcher = o.fetcher ?? safeFetch;
  const steps: string[] = [];
  const out: ScanOutput = { verdict: 'ok', next_step: '' };
  let blocked = false;
  let issues = false;

  if (parts.includes('secrets')) {
    const r = scanTree(root, dir);
    const reach = await gitReach(root, [...new Set(r.findings.map((f) => f.file))]);
    out.secrets = {
      files_scanned: r.files,
      findings: r.findings.slice(0, 50).map(({ title: _t, ...f }) => {
        void _t;
        const canReach = reach.get(f.file) ?? true;
        return { ...f, severity: canReach ? f.severity : 'low', can_reach_git: canReach };
      }),
    };
    const bad = out.secrets.findings.filter((f) => f.severity !== 'low');
    if (bad.some((f) => f.severity === 'high')) blocked = true;
    if (bad.length) {
      issues = true;
      steps.push(
        pick(
          'Уберите секреты из кода: перенесите в .env (он должен быть в .gitignore) и читайте через переменные окружения. Если секрет уже попал в git или в интернет — отзовите его у сервиса и выпустите новый.',
          'Move secrets out of the code into .env (it must be in .gitignore) and read them from environment variables. If a secret already reached git or the internet, revoke it at the service and issue a new one.',
        ),
      );
    }
  }

  if (parts.includes('bundle')) {
    const b = scanBundles(root, dir);
    out.bundle = {
      dirs: b.dirs,
      findings: b.findings.slice(0, 30).map(({ title: _t, ...f }) => {
        void _t;
        return { ...f, can_reach_git: false };
      }),
    };
    if (out.bundle.findings.some((f) => f.severity === 'high')) {
      blocked = true;
      steps.push(
        pick(
          'В собранных файлах (их скачивает браузер) есть секрет. Уберите его из кода приложения, пересоберите и замените ключ у сервиса.',
          'A secret is inside the built files (the browser downloads them). Remove it from the app code, rebuild, and replace the key at the service.',
        ),
      );
    }
  }

  if (parts.includes('code')) {
    const semgrep = await semgrepScan(root, dir);
    const findings = [...builtinCodeScan(root, dir), ...(semgrep ?? [])];
    out.code = {
      engine: semgrep ? 'builtin + semgrep' : 'builtin',
      findings: findings.slice(0, 40),
    };
    if (findings.some((f) => f.severity === 'high')) blocked = true;
    if (findings.some((f) => f.severity !== 'low')) {
      issues = true;
      steps.push(
        pick(
          'Исправьте находки в коде (поле fix у каждой), затем запустите run_checks.',
          'Fix the code findings (see fix on each), then run run_checks.',
        ),
      );
    }
  }

  if (parts.includes('rls')) {
    const tables = rlsFromMigrations(dir);
    if (!tables) {
      out.rls = { status: 'skipped', source: 'none', tables: [], problems: [] };
    } else {
      const lines = tables.flatMap(describeTable);
      const problems = tables.flatMap((t) => t.problems);
      const publicRead = new Set(tables.filter((t) => t.publicRead).map((t) => t.table));
      let status: 'ok' | 'issues' = problems.length ? 'issues' : 'ok';
      let source = 'migrations';
      if (o.rlsProbe) {
        const cfg = publicSupabaseConfig(dir);
        if (!cfg.url || !cfg.key || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(cfg.url)) {
          lines.push(
            pick(
              'Проба не выполнена: не найдены SUPABASE_URL (вида https://<проект>.supabase.co) и публичный ключ.',
              'Probe skipped: SUPABASE_URL (https://<project>.supabase.co) and the public key were not found.',
            ),
          );
        } else if (isAdminKey(cfg.key)) {
          lines.push(
            pick(
              'Проба не выполнена: в переменной публичного ключа лежит секретный ключ. Замените его на публичный.',
              'Probe skipped: the public key variable holds a secret key. Replace it with the publishable key.',
            ),
          );
          status = 'issues';
          blocked = true;
        } else {
          source = 'migrations + probe';
          for (const p of await probeTables(
            cfg.url,
            cfg.key,
            tables.map((t) => t.table),
            fetcher,
          )) {
            const line = `${p.table}: ${
              {
                readable: pick(
                  'ПРОБА: данные видны без входа',
                  'PROBE: rows are visible without sign-in',
                ),
                no_rows: pick(
                  'проба: без входа строк не видно',
                  'probe: no rows visible without sign-in',
                ),
                protected: pick('проба: доступ закрыт', 'probe: access denied'),
                missing: pick('проба: таблицы нет в API', 'probe: table not in the API'),
                error: pick('проба: ошибка запроса', 'probe: request failed'),
              }[p.result]
            }`;
            lines.push(line);
            if (p.result === 'readable' && !publicRead.has(p.table)) {
              status = 'issues';
              problems.push(line);
            }
          }
        }
      }
      out.rls = { status, source, tables: lines, problems };
      if (status === 'issues') {
        blocked = true;
        steps.push(
          pick(
            'Закройте таблицы: RLS включён для каждой (alter table <имя> enable row level security;), а правила пускают человека только к его строкам: using ((select auth.uid()) = user_id), для записи ещё with check. У представлений: with (security_invoker = true). Если человек подтвердил, что таблица публичная, добавьте в миграцию строку «-- vibelane:public-read <имя>» (для форм, куда пишут все: public-insert).',
            'Close the tables: RLS on for each (alter table <name> enable row level security;) and policies that let people reach only their own rows: using ((select auth.uid()) = user_id), plus with check for writing. For views: with (security_invoker = true). If the person confirms that a table is meant to be public, add the line "-- vibelane:public-read <name>" to the migration (for forms anyone can fill in: public-insert).',
          ),
        );
      }
    }
  }

  if (parts.includes('dependencies')) {
    out.dependencies = await scanDependencies(dir, fetcher);
    if ((out.dependencies.counts.critical ?? 0) + (out.dependencies.counts.high ?? 0))
      blocked = true;
    if (out.dependencies.status === 'issues') {
      issues = true;
      steps.push(
        pick(
          'Обновите уязвимые пакеты (для npm: npm audit fix), затем запустите run_checks.',
          'Update the vulnerable packages (for npm: npm audit fix), then run run_checks.',
        ),
      );
    }
  }

  out.verdict = blocked ? 'blocked' : issues ? 'issues' : 'ok';
  if (!steps.length)
    steps.push(
      pick(
        'Проблем не найдено. Можно двигаться к публикации.',
        'No problems found. You can move on to publishing.',
      ),
    );
  out.next_step = steps.join(' ');
  return out;
}

export type CompactScan = z.infer<typeof output>;

export function summarizeScan(o: CompactScan): string {
  const names: Record<(typeof SCAN_SECTIONS)[number], string> = {
    secrets: pick('секреты', 'secrets'),
    bundle: pick('сборка', 'bundle'),
    code: pick('код', 'code'),
    rls: 'RLS',
    dependencies: pick('зависимости', 'dependencies'),
  };
  const parts = SCAN_SECTIONS.filter((k) => o.parts[k]).map(
    (k) => `${names[k]}: ${o.parts[k]!.status}`,
  );
  return `${o.verdict.toUpperCase()}. ${parts.join('; ')}. ${o.next_step}`;
}

export function makeSecurityScanTool(fetcher: Fetcher = safeFetch) {
  return defineTool({
    name: 'security_scan',
    title: 'Security scan',
    description:
      'Find leaked secrets (code and built files), risky code, tables without row-level security, and vulnerable dependencies. Run before publishing.',
    input: z.object({
      path: z.string().optional().describe('Folder inside the project, default "."'),
      scan: z
        .array(z.enum(SCAN_PARTS as [ScanPart, ...ScanPart[]]))
        .optional()
        .describe('Default: all'),
      rls_probe: z
        .boolean()
        .optional()
        .describe('Ask the person first: read-only request to their Supabase with its public key'),
    }),
    output,
    readOnly: true,
    openWorld: true,
    async run(args, { root }) {
      const dir = resolveInside(root, args.path ?? '.');
      if (!isDirectory(dir))
        throw VibeError.of('path_not_found', 'pathMissing', 'pathMissingFix', {
          path: args.path ?? '.',
        });
      const started = Date.now();
      const out = await scanProject(root, dir, {
        parts: args.scan,
        rlsProbe: args.rls_probe,
        fetcher,
      });
      record(root, { kind: 'scan', status: out.verdict, duration_ms: Date.now() - started });
      return compactScan(out);
    },
    summarize: summarizeScan,
  });
}
