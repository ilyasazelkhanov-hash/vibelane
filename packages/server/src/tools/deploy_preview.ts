import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import * as z from 'zod/v4';
import { TARGETS, type DeployRequest, type Target } from '../deploy/targets.js';
import { VibeError } from '../errors.js';
import { updateState } from '../hooks/state.js';
import { pick } from '../i18n.js';
import { JobStore } from '../jobs.js';
import { assertOnline } from '../net.js';
import { record } from '../journal.js';
import { isDirectory, resolveInside, toPosix } from '../paths.js';
import { CHECK_NAMES, readPackageJson } from '../project.js';
import { scanFolders } from '../scan/bundle.js';
import { defineTool } from '../tool.js';
import { finish, planChecks, runPlan } from './run_checks.js';
import { scanProject } from './security_scan.js';

const output = z.object({
  status: z.enum(['needs_confirmation', 'refused', 'deployed', 'failed', 'running']),
  job_id: z.string().optional(),
  target: z.string(),
  folder: z.string().optional(),
  gate: z.array(z.string()).describe('what was checked and the result'),
  plan: z.string().optional(),
  confirm_token: z.string().optional(),
  url: z.string().optional(),
  log_tail: z.string().optional(),
  next_step: z.string(),
});
type Output = z.infer<typeof output>;

const SITE_DIRS = ['dist', 'build', 'out', 'public', 'site', '_site', 'www'];
const NAME = /^[a-z0-9][a-z0-9-]{0,56}[a-z0-9]$/;
const TOKEN_TTL_MS = 15 * 60_000;

interface Pending {
  key: string;
  fingerprint: string;
  expires: number;
}
const pending = new Map<string, Pending>();
const jobs = new JobStore<Output>();

/** Size, count and a hash of names, sizes and times: changes when anything in the folder changes. */
export function fingerprint(dir: string): {
  files: number;
  bytes: number;
  biggest: number;
  hash: string;
} {
  const h = createHash('sha256');
  let files = 0;
  let bytes = 0;
  let biggest = 0;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const e of readdirSync(cur, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const abs = join(cur, e.name);
      if (e.isSymbolicLink() || e.name === '.git' || e.name === 'node_modules') continue;
      if (e.isDirectory()) stack.push(abs);
      else if (e.isFile()) {
        const st = statSync(abs);
        files++;
        bytes += st.size;
        biggest = Math.max(biggest, st.size);
        h.update(`${toPosix(relative(dir, abs))}\0${st.size}\0${st.mtimeMs}\n`);
      }
    }
  }
  return { files, bytes, biggest, hash: h.digest('hex') };
}

function findSiteDir(root: string): string | null {
  for (const d of SITE_DIRS) if (existsSync(join(root, d, 'index.html'))) return join(root, d);
  return null;
}

function defaultName(root: string): string {
  const raw = readPackageJson(root)?.name ?? basename(root);
  const name = raw
    .toLowerCase()
    .replace(/^@[^/]+\//, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 58);
  return NAME.test(name) ? name : 'my-site';
}

/** Checks + security scan of the project and of the folder that will be published. */
async function gate(
  root: string,
  dir: string,
  target: Target,
): Promise<{ ok: boolean; lines: string[] }> {
  const lines: string[] = [];
  let ok = true;
  const plan = await planChecks(root, CHECK_NAMES);
  if (plan.length) {
    const started = Date.now();
    const checks = finish(await runPlan(root, plan, 15 * 60_000), '.');
    updateState(root, (s) => ({
      ...s,
      checks: { at: started, status: checks.status === 'failed' ? 'failed' : 'passed' },
      stopBlocks: 0,
    }));
    record(root, { kind: 'checks', status: checks.status, duration_ms: Date.now() - started });
    for (const r of checks.results) lines.push(`check ${r.name}: ${r.passed ? 'ok' : 'FAILED'}`);
    if (checks.status === 'failed') ok = false;
  } else {
    lines.push(
      pick(
        'проверок нет (нет скриптов lint/test/build)',
        'no checks found (no lint/test/build scripts)',
      ),
    );
  }
  const scan = await scanProject(root, root);
  lines.push(`security_scan: ${scan.verdict}`);
  if (scan.verdict === 'blocked') {
    ok = false;
    const why = [
      ...(scan.secrets?.findings ?? [])
        .filter((f) => f.severity === 'high')
        .map((f) => `${f.file}:${f.line} ${f.rule}`),
      ...(scan.bundle?.findings ?? [])
        .filter((f) => f.severity === 'high')
        .map((f) => `${f.file}:${f.line} ${f.rule}`),
      ...(scan.code?.findings ?? [])
        .filter((f) => f.severity === 'high')
        .map((f) => `${f.file}:${f.line} ${f.rule}`),
      ...(scan.rls?.status === 'issues'
        ? scan.rls.tables.filter((t) => /RLS (off|выключен)|PROBE|ПРОБА/.test(t))
        : []),
    ];
    lines.push(...why.slice(0, 12).map((w) => `  ${w}`));
  }
  const leaks = scanFolders(root, [dir]).filter((f) => f.severity === 'high');
  if (leaks.length) {
    ok = false;
    lines.push(...leaks.slice(0, 6).map((f) => `site file ${f.file}:${f.line} ${f.rule}`));
  }
  const fp = fingerprint(dir);
  if (fp.files > target.limits.maxFiles) {
    ok = false;
    lines.push(`too many files: ${fp.files} > ${target.limits.maxFiles}`);
  }
  if (fp.biggest > target.limits.maxFileBytes) {
    ok = false;
    lines.push(
      `a file is too big: ${Math.round(fp.biggest / 1048576)} MiB > ${target.limits.maxFileBytes / 1048576} MiB`,
    );
  }
  if (target.limits.maxTotalBytes && fp.bytes > target.limits.maxTotalBytes) {
    ok = false;
    lines.push(`site too big: ${Math.round(fp.bytes / 1048576)} MiB`);
  }
  return { ok, lines };
}

export function makeDeployPreviewTool(targets: Record<string, Target> = TARGETS) {
  return defineTool({
    name: 'deploy_preview',
    title: 'Deploy preview',
    description:
      'Publish the built site to Cloudflare Pages or GitHub Pages. Runs checks and security scan first and refuses when red. Call once to get the plan and confirm_token, show the plan to the person, and call again with the token only after they say yes.',
    input: z.object({
      target: z.enum(['cloudflare', 'github_pages']),
      folder: z
        .string()
        .optional()
        .describe('Built site folder, default: found (dist, build, out…)'),
      name: z.string().optional().describe('Cloudflare project name'),
      production: z.boolean().optional().describe('Cloudflare main address instead of preview'),
      confirm_token: z.string().optional(),
      job_id: z.string().optional(),
    }),
    output,
    readOnly: false,
    destructive: true,
    openWorld: true,
    async run(args, { root }) {
      if (args.job_id) {
        const job = jobs.get(args.job_id);
        if (!job)
          throw VibeError.of('unknown_job', 'unknownJob', 'unknownJobFix', { id: args.job_id });
        return settle(job);
      }
      assertOnline();
      const target = targets[args.target];
      if (!target)
        throw new VibeError(
          'bad_target',
          `Unknown target ${args.target}`,
          'Use cloudflare or github_pages.',
        );
      const dir = args.folder ? resolveInside(root, args.folder) : findSiteDir(root);
      if (!dir || !isDirectory(dir) || !existsSync(join(dir, 'index.html')))
        throw new VibeError(
          'no_site',
          pick(
            'Не найдена собранная папка сайта с index.html.',
            'No built site folder with index.html was found.',
          ),
          pick(
            'Соберите проект (обычно npm run build) или укажите folder.',
            'Build the project (usually npm run build) or pass folder.',
          ),
        );
      const relDir = toPosix(relative(root, dir)) || '.';
      if (relDir === '.')
        throw new VibeError(
          'root_folder',
          pick(
            'Нельзя публиковать весь проект целиком.',
            'Publishing the whole project folder is not allowed.',
          ),
          pick(
            'Соберите сайт в отдельную папку (dist) и укажите её.',
            'Build the site into its own folder (dist) and pass it.',
          ),
        );
      const name = args.name ?? defaultName(root);
      if (!NAME.test(name))
        throw new VibeError(
          'bad_name',
          `Bad project name "${name}"`,
          'Use 2–58 lowercase letters, digits and dashes.',
        );
      const req: DeployRequest = { root, dir, relDir, name, production: args.production ?? false };
      const key = `${target.id}|${relDir}|${name}|${req.production}`;
      const base = { target: target.id, folder: relDir };

      if (args.confirm_token) {
        const p = pending.get(args.confirm_token);
        pending.delete(args.confirm_token);
        if (
          !p ||
          p.key !== key ||
          p.expires < Date.now() ||
          p.fingerprint !== fingerprint(dir).hash
        )
          return {
            ...base,
            status: 'refused' as const,
            gate: [
              pick(
                'подтверждение устарело или не подходит',
                'confirmation expired or does not match',
              ),
            ],
            next_step: pick(
              'Файлы или параметры изменились, либо прошло больше 15 минут. Вызовите deploy_preview без confirm_token, чтобы заново проверить и получить план.',
              'Files or settings changed, or more than 15 minutes passed. Call deploy_preview without confirm_token to check again and get a new plan.',
            ),
          };
        return settle(
          jobs.start(async () => {
            const started = Date.now();
            const r = await target.deploy(req);
            record(root, {
              kind: 'deploy',
              status: r.ok ? 'deployed' : 'failed',
              duration_ms: Date.now() - started,
              detail: `${target.id} ${r.url ?? ''}`.trim(),
            });
            return {
              ...base,
              status: r.ok ? ('deployed' as const) : ('failed' as const),
              gate: [
                pick(
                  'проверки пройдены, человек подтвердил',
                  'checks passed, the person confirmed',
                ),
              ],
              url: r.url,
              log_tail: r.log,
              next_step: r.ok
                ? [
                    pick(
                      `Откройте адрес и проверьте сайт (можно через ui_check).`,
                      `Open the address and check the site (ui_check can help).`,
                    ),
                    r.note,
                  ]
                    .filter(Boolean)
                    .join(' ')
                : pick(
                    'Публикация не удалась. Прочитайте log_tail и объясните человеку причину простыми словами.',
                    'The deploy failed. Read log_tail and explain the cause to the person in plain words.',
                  ),
            };
          }),
        );
      }

      return settle(
        jobs.start(async () => {
          const g = await gate(root, dir, target);
          if (!g.ok)
            return {
              ...base,
              status: 'refused' as const,
              gate: g.lines,
              next_step: pick(
                'Публикация остановлена: проверки или сканер безопасности нашли проблемы (см. gate). Исправьте их (security_scan и run_checks подскажут как) и попробуйте снова.',
                'Deploy stopped: checks or the security scan found problems (see gate). Fix them (security_scan and run_checks explain how) and try again.',
              ),
            };
          const token = `dp_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
          pending.set(token, {
            key,
            fingerprint: fingerprint(dir).hash,
            expires: Date.now() + TOKEN_TTL_MS,
          });
          const pre = await target.prerequisite(req);
          return {
            ...base,
            status: 'needs_confirmation' as const,
            gate: g.lines,
            plan: [target.describe(req), pre].filter(Boolean).join(' '),
            confirm_token: token,
            next_step: pick(
              'Покажите человеку plan и спросите, публиковать ли. Только после явного «да» вызовите deploy_preview с теми же параметрами и confirm_token (действует 15 минут).',
              'Show the person the plan and ask whether to publish. Only after a clear yes, call deploy_preview with the same arguments and confirm_token (valid 15 minutes).',
            ),
          };
        }),
      );

      async function settle(job: ReturnType<typeof jobs.start>): Promise<Output> {
        if (await jobs.wait(job, 50_000)) {
          if (job.error) throw job.error;
          return job.result!;
        }
        return {
          target: args.target,
          status: 'running',
          job_id: job.id,
          gate: [],
          next_step: pick(
            `Ещё идёт. Вызовите deploy_preview с job_id "${job.id}".`,
            `Still running. Call deploy_preview with job_id "${job.id}".`,
          ),
        };
      }
    },
    summarize: (o) =>
      `${o.status.toUpperCase()} ${o.target}${o.url ? ` ${o.url}` : ''}. ${o.next_step}`,
  });
}
