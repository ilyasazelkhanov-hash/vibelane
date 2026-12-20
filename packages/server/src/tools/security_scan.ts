import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as z from 'zod/v4';
import { VibeError } from '../errors.js';
import { run } from '../exec.js';
import { git, isGitRepo } from '../git.js';
import { pick } from '../i18n.js';
import { safeFetch, type Fetcher } from '../net.js';
import { isDirectory, resolveInside } from '../paths.js';
import { scanTree } from '../secrets.js';
import { defineTool } from '../tool.js';

const finding = z.object({
  file: z.string(),
  line: z.number(),
  rule: z.string(),
  severity: z.enum(['high', 'medium', 'low']),
  preview: z.string(),
  can_reach_git: z.boolean(),
});

const output = z.object({
  verdict: z.enum(['ok', 'issues', 'blocked']),
  secrets: z.object({ files_scanned: z.number(), findings: z.array(finding) }).optional(),
  dependencies: z
    .object({
      status: z.enum(['ok', 'issues', 'skipped', 'error']),
      source: z.string(),
      counts: z.record(z.string(), z.number()),
      items: z.array(z.string()).describe('package (severity): problem'),
      note: z.string().optional(),
    })
    .optional(),
  next_step: z.string(),
});
type Deps = NonNullable<z.infer<typeof output>['dependencies']>;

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

export function makeSecurityScanTool(fetcher: Fetcher = safeFetch) {
  return defineTool({
    name: 'security_scan',
    title: 'Security scan',
    description:
      'Find leaked secrets (keys, tokens, passwords) and vulnerable dependencies. Never shows secret values. Run before publishing.',
    input: z.object({
      path: z.string().optional().describe('Folder inside the project, default "."'),
      scan: z
        .array(z.enum(['secrets', 'dependencies']))
        .optional()
        .describe('Default: both'),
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
      const scan = args.scan ?? ['secrets', 'dependencies'];
      let secrets: z.infer<typeof output>['secrets'];
      if (scan.includes('secrets')) {
        const r = scanTree(root, dir);
        const reach = await gitReach(root, [...new Set(r.findings.map((f) => f.file))]);
        secrets = {
          files_scanned: r.files,
          findings: r.findings.slice(0, 50).map((f) => {
            const canReach = reach.get(f.file) ?? true;
            const { title: _title, ...rest } = f;
            void _title;
            return { ...rest, severity: canReach ? f.severity : 'low', can_reach_git: canReach };
          }),
        };
      }
      const dependencies = scan.includes('dependencies')
        ? await scanDependencies(dir, fetcher)
        : undefined;

      const badSecrets = secrets?.findings.filter((f) => f.severity !== 'low') ?? [];
      const highSecrets = badSecrets.filter((f) => f.severity === 'high');
      const badDeps = (dependencies?.counts.critical ?? 0) + (dependencies?.counts.high ?? 0);
      const verdict: z.infer<typeof output>['verdict'] =
        highSecrets.length || badDeps
          ? 'blocked'
          : badSecrets.length || dependencies?.status === 'issues'
            ? 'issues'
            : 'ok';
      const steps: string[] = [];
      if (badSecrets.length) {
        steps.push(
          pick(
            'Уберите секреты из кода: перенесите в файл .env (он должен быть в .gitignore) и читайте через переменные окружения. Если секрет уже попал в git или в интернет — отзовите его у сервиса и выпустите новый.',
            'Move secrets out of the code into a .env file (it must be in .gitignore) and read them from environment variables. If a secret already reached git or the internet, revoke it at the service and issue a new one.',
          ),
        );
      }
      if (dependencies?.status === 'issues') {
        steps.push(
          pick(
            'Обновите уязвимые пакеты (для npm: npm audit fix), затем запустите run_checks.',
            'Update the vulnerable packages (for npm: npm audit fix), then run run_checks.',
          ),
        );
      }
      if (!steps.length)
        steps.push(
          pick(
            'Проблем не найдено. Можно двигаться к публикации.',
            'No problems found. You can move on to publishing.',
          ),
        );
      return { verdict, secrets, dependencies, next_step: steps.join(' ') };
    },
    summarize(o) {
      const s = o.secrets
        ? `${o.secrets.findings.length} ${pick('находок секретов', 'secret finding(s)')}`
        : '';
      const d = o.dependencies
        ? `${pick('зависимости', 'dependencies')}: ${o.dependencies.status}`
        : '';
      return `${o.verdict.toUpperCase()}. ${[s, d].filter(Boolean).join('; ')}. ${o.next_step}`;
    },
  });
}
