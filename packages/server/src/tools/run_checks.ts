import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as z from 'zod/v4';
import { VibeError } from '../errors.js';
import { hasProgram, run } from '../exec.js';
import { pick, t } from '../i18n.js';
import { isDirectory, resolveInside, toPosix } from '../paths.js';
import {
  CHECK_NAMES,
  detectPackageManager,
  findCheckScripts,
  readPackageJson,
  type CheckName,
} from '../project.js';
import { tail } from '../redact.js';
import { updateState } from '../hooks/state.js';
import { JobStore } from '../jobs.js';
import { record } from '../journal.js';
import { defineTool } from '../tool.js';

const checkResult = z.object({
  name: z.string(),
  command: z.string(),
  passed: z.boolean(),
  exit_code: z.number().nullable(),
  output_tail: z.string(),
});
type CheckResult = z.infer<typeof checkResult>;

const output = z.object({
  status: z.enum(['passed', 'failed', 'running', 'nothing_to_run']),
  job_id: z.string().optional(),
  folder: z.string().optional(),
  results: z.array(checkResult),
  next_step: z.string(),
});
type Output = z.infer<typeof output>;

interface PlannedCheck {
  name: string;
  command: string;
  args: string[];
}

export async function planChecks(dir: string, wanted: CheckName[]): Promise<PlannedCheck[]> {
  const pkg = readPackageJson(dir);
  const plan: PlannedCheck[] = [];
  if (pkg) {
    const pm = detectPackageManager(dir);
    const scripts = findCheckScripts(pkg);
    for (const name of wanted) {
      const script = scripts[name];
      if (script) plan.push({ name, command: pm, args: ['run', script] });
    }
  }
  if (existsSync(join(dir, 'pyproject.toml')) || existsSync(join(dir, 'requirements.txt'))) {
    if (wanted.includes('lint') && (await hasProgram('ruff')))
      plan.push({ name: 'lint', command: 'ruff', args: ['check', '.'] });
    if (wanted.includes('test') && (await hasProgram('pytest')))
      plan.push({ name: 'test', command: 'pytest', args: ['-q'] });
  }
  return plan;
}

export async function runPlan(
  dir: string,
  plan: PlannedCheck[],
  timeoutMs: number,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const c of plan) {
    const r = await run(c.command, c.args, { cwd: dir, timeoutMs });
    results.push({
      name: c.name,
      command: [c.command, ...c.args].join(' '),
      passed: r.exitCode === 0 && !r.timedOut,
      exit_code: r.exitCode,
      output_tail: r.notFound
        ? pick(`Программа ${c.command} не найдена.`, `Program ${c.command} was not found.`)
        : (r.timedOut
            ? pick(
                `[Остановлено по таймауту через ${Math.round(r.durationMs / 1000)} с]\n`,
                `[Stopped by timeout after ${Math.round(r.durationMs / 1000)} s]\n`,
              )
            : '') + tail(`${r.stdout}\n${r.stderr}`),
    });
  }
  return results;
}

export function finish(results: CheckResult[], folder: string): Output {
  const failed = results.filter((r) => !r.passed);
  return {
    status: failed.length ? 'failed' : 'passed',
    folder,
    results,
    next_step: failed.length
      ? pick(
          `Не прошло: ${failed.map((f) => f.name).join(', ')}. Прочитайте output_tail, исправьте причину и запустите run_checks снова. Не отключайте проверки.`,
          `Failed: ${failed.map((f) => f.name).join(', ')}. Read output_tail, fix the cause and run run_checks again. Do not turn checks off.`,
        )
      : pick(
          'Все проверки прошли. Сохраните контрольную точку (checkpoint).',
          'All checks passed. Save a checkpoint.',
        ),
  };
}

const jobs = new JobStore<Output>();

export const runChecksTool = defineTool({
  name: 'run_checks',
  title: 'Run checks',
  description:
    "Run the project's lint, typecheck, test and build; report failures. Long runs return a job_id to poll.",
  input: z.object({
    checks: z
      .array(z.enum(CHECK_NAMES as [CheckName, ...CheckName[]]))
      .optional()
      .describe('Default: all found'),
    path: z.string().optional().describe('Folder inside the project, default "."'),
    job_id: z.string().optional().describe('Get the result of an earlier run'),
    wait_seconds: z
      .number()
      .int()
      .min(0)
      .max(110)
      .optional()
      .describe('Wait before returning a job_id, default 50'),
  }),
  output,
  readOnly: false,
  async run(args, { root }) {
    const waitMs = (args.wait_seconds ?? 50) * 1000;
    if (args.job_id) {
      const job = jobs.get(args.job_id);
      if (!job)
        throw VibeError.of('unknown_job', 'unknownJob', 'unknownJobFix', { id: args.job_id });
      return await settle(job, waitMs);
    }
    const dir = resolveInside(root, args.path ?? '.');
    if (!isDirectory(dir))
      throw VibeError.of('path_not_found', 'pathMissing', 'pathMissingFix', {
        path: args.path ?? '.',
      });
    const folder = toPosix(dir.slice(root.length).replace(/^[\\/]/, '')) || '.';
    const plan = await planChecks(dir, args.checks ?? CHECK_NAMES);
    if (plan.length === 0)
      updateState(root, (s) => ({ ...s, checks: { at: Date.now(), status: 'nothing_to_run' } }));
    if (plan.length === 0)
      return {
        status: 'nothing_to_run' as const,
        folder,
        results: [],
        next_step: `${t('noPackageJson')} ${t('noPackageJsonFix')}`,
      };
    const timeoutMs = Number(process.env.VIBELANE_CHECK_TIMEOUT_MS) || 15 * 60_000;
    const job = jobs.start(async () => {
      const startedAt = Date.now();
      const out = finish(await runPlan(dir, plan, timeoutMs), folder);
      record(root, {
        kind: 'checks',
        status: out.status,
        duration_ms: Date.now() - startedAt,
        detail: out.results.map((r) => `${r.name}:${r.passed ? 'ok' : 'fail'}`).join(' '),
      });
      updateState(root, (s) => ({
        ...s,
        checks: { at: startedAt, status: out.status === 'failed' ? 'failed' : 'passed' },
        stopBlocks: 0,
      }));
      return out;
    });
    return await settle(job, waitMs);

    async function settle(j: typeof job, ms: number): Promise<Output> {
      if (await jobs.wait(j, ms)) {
        if (j.error) throw j.error;
        return j.result!;
      }
      return {
        status: 'running' as const,
        job_id: j.id,
        results: [],
        next_step: pick(
          `Проверки ещё идут. Вызовите run_checks с job_id="${j.id}".`,
          `Checks are still running. Call run_checks with job_id="${j.id}".`,
        ),
      };
    }
  },
  summarize(o) {
    if (o.status === 'passed' || o.status === 'failed') {
      const marks = o.results.map((r) => `${r.passed ? '✓' : '✗'} ${r.name}`).join(', ');
      return `${o.status.toUpperCase()}: ${marks}. ${o.next_step}`;
    }
    return o.next_step;
  },
});
