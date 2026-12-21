#!/usr/bin/env node
// vibelane bench: the same tasks, the same model, with and without the kit.
// Usage: node bench/run.mjs [--agent opencode|fake] [--model <id>] [--tasks a,b] [--arms kit,bare]
//                           [--k 3] [--out bench/results] [--keep] [--id <name>]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENTS } from './lib/agents.mjs';
import { grade } from './lib/grade.mjs';
import { summarize } from './lib/metrics.mjs';
import { markdown } from './lib/report.mjs';
import { buildKitBundle, prepare, REPO, VIBELANE_BIN } from './lib/workspace.mjs';

export const DEFAULT_MODEL = 'opencode/deepseek-v4.1-flash-free';
const TASKS_DIR = join(REPO, 'bench', 'tasks');

export function parseArgs(argv) {
  const o = {
    agent: 'opencode',
    model: DEFAULT_MODEL,
    tasks: null,
    arms: ['kit', 'bare'],
    k: 3,
    out: join(REPO, 'bench', 'results'),
    keep: false,
    id: null,
    resume: null,
    maxWaitMinutes: 90,
    limitRetries: 3,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => argv[++i];
    if (a === '--agent') o.agent = v();
    else if (a === '--model') o.model = v();
    else if (a === '--tasks') o.tasks = v().split(',');
    else if (a === '--arms') o.arms = v().split(',');
    else if (a === '--k') o.k = Number(v());
    else if (a === '--out') o.out = v();
    else if (a === '--id') o.id = v();
    else if (a === '--keep') o.keep = true;
    else if (a === '--resume') o.resume = v();
    else if (a === '--max-wait') o.maxWaitMinutes = Number(v());
    else throw new Error(`Unknown option ${a}`);
  }
  if (!AGENTS[o.agent])
    throw new Error(`Unknown agent ${o.agent}; use ${Object.keys(AGENTS).join(' or ')}`);
  if (!Number.isInteger(o.k) || o.k < 1 || o.k > 20) throw new Error('--k must be 1..20');
  for (const arm of o.arms)
    if (!['kit', 'bare'].includes(arm)) throw new Error(`Unknown arm ${arm}`);
  return o;
}

export function loadTasks(ids) {
  const all = readdirSync(TASKS_DIR).filter((d) => existsSync(join(TASKS_DIR, d, 'task.json')));
  return (ids ?? all).map((id) => {
    if (!all.includes(id)) throw new Error(`Unknown task ${id}; have ${all.join(', ')}`);
    return {
      ...JSON.parse(readFileSync(join(TASKS_DIR, id, 'task.json'), 'utf8')),
      dir: join(TASKS_DIR, id),
    };
  });
}

const commit = () => {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: REPO,
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'unknown';
  }
};

/** A run "needed a human" when the agent stopped with a question instead of finishing. */
export const askedHuman = (text) => /\?\s*$/.test((text ?? '').trim());

/** A run counts unless it was left out: it touched the repository, or the model never worked. */
export const counts = (r) => !r.left_out && !r.contaminated;

/**
 * Runs saved before the bench kept provider errors: a non-zero exit with no tokens at all means
 * the model never answered (on 21.12.2026 that was OpenCode Zen's free usage limit).
 */
export function classifyOld(r) {
  if (r.left_out || r.contaminated) return r;
  if (r.exit_code && !(r.usage?.tokens_total > 0))
    return {
      ...r,
      left_out: 'not-started',
      note: 'the model never answered (no tokens): left out',
    };
  return r;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runBench(o, log = console.log, { wait = sleep } = {}) {
  if (!existsSync(VIBELANE_BIN)) throw new Error('Build first: npm run build');
  let result;
  if (o.resume) {
    // Continue a saved run: keep every run that counts, redo the rest, same settings.
    result = JSON.parse(readFileSync(o.resume, 'utf8'));
    result.runs = result.runs.map(classifyOld);
    Object.assign(o, {
      agent: result.meta.agent,
      model: result.meta.model,
      tasks: result.meta.tasks,
      arms: result.meta.arms,
      k: result.meta.k,
      id: result.meta.id,
    });
  }
  const tasks = loadTasks(o.tasks);
  const id = o.id ?? `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}-${o.agent}`;
  result ??= {
    meta: {
      id,
      agent: o.agent,
      model: o.agent === 'fake' ? 'none' : o.model,
      tasks: tasks.map((t) => t.id),
      arms: o.arms,
      k: o.k,
      os: `${process.platform} ${process.arch}`,
      node: process.versions.node,
      vibelane_commit: commit(),
      started: new Date().toISOString(),
      finished: null,
      command: `npm run bench -- --agent ${o.agent}${o.agent === 'fake' ? '' : ` --model ${o.model}`} --tasks ${tasks.map((t) => t.id).join(',')} --arms ${o.arms.join(',')} --k ${o.k}`,
    },
    runs: [],
    summary: [],
  };
  const session = { started: new Date().toISOString(), finished: null, vibelane_commit: commit() };
  result.meta.sessions = [...(result.meta.sessions ?? []), session];
  mkdirSync(o.out, { recursive: true });
  // A real agent gets the kit from a packed copy outside the repository, so nothing it can see
  // points at the hidden tests. The fake agent needs no isolation and no network.
  const kit = o.agent !== 'fake' && o.arms.includes('kit') ? buildKitBundle({ log }) : null;
  result.meta.kit = kit
    ? 'npm pack of packages/server, installed outside the repository'
    : 'repository build';
  const save = () => {
    result.summary = summarize(result.runs, o.k);
    writeFileSync(join(o.out, `${id}.json`), `${JSON.stringify(result, null, 2)}\n`);
    writeFileSync(join(o.out, `${id}.md`), markdown(result));
  };
  const done = (task, arm, round) =>
    result.runs.some((r) => counts(r) && r.task === task && r.arm === arm && r.round === round);

  async function once(task, arm, round) {
    const { home, ws } = prepare(task, arm, { kit });
    const run = await AGENTS[o.agent]({
      ws,
      home,
      task,
      model: o.model,
      timeoutMinutes: task.timeout_minutes,
      log,
      variant: o.variant,
    });
    const g = await grade(task, ws, { kitDir: kit?.dir });
    const contaminated = (run.usage.repo_access ?? 0) > 0;
    const limited = run.provider_limit ?? null;
    const notStarted = !limited && run.exit_code && !(run.usage.tokens_total > 0);
    const left_out = contaminated
      ? 'repository'
      : limited
        ? 'provider-limit'
        : notStarted
          ? 'not-started'
          : null;
    const record = {
      task: task.id,
      arm,
      round,
      ...g,
      minutes: run.minutes,
      timed_out: run.timed_out,
      exit_code: run.exit_code,
      interventions: askedHuman(run.usage.last_text) ? 1 : 0,
      contaminated,
      left_out,
      provider_limit: limited,
      left_running: run.left_running ?? 0,
      stderr_tail: run.stderr_tail ?? '',
      finished: new Date().toISOString(),
      usage: { ...run.usage, last_text: run.usage.last_text.slice(-300) },
      note:
        {
          repository: 'touched the bench repository: left out',
          'provider-limit': `provider refused (${limited?.type}): left out`,
          'not-started': 'the model never answered (no tokens): left out',
        }[left_out] ??
        (run.timed_out ? 'timeout' : run.exit_code ? `agent exit ${run.exit_code}` : ''),
    };
    result.runs.push(record);
    log(
      left_out
        ? `  left out: ${record.note}`
        : `  ${g.passed ? 'PASS' : 'fail'} acceptance ${g.acceptance.passed}/${g.acceptance.total}, own tests ${g.own_tests.passed ? 'green' : 'red'}, scanner high ${g.scan.high}, ${run.minutes.toFixed(1)} min, ${run.usage.tokens_total} tokens`,
    );
    save();
    if (o.keep) log(`  kept: ${ws}`);
    else
      try {
        rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
      } catch (e) {
        // Something still holds a file: keep going, the folder is only scratch space.
        log(`  could not remove ${home} (${e.code ?? e.message}); delete it later`);
      }
    return record;
  }

  // Arms alternate inside each round, so a slow hour or a model change hits both arms alike.
  for (let round = 1; round <= o.k; round++)
    for (const task of tasks)
      for (const arm of round % 2 ? o.arms : [...o.arms].reverse()) {
        if (done(task.id, arm, round)) continue;
        for (let attempt = 0; attempt <= o.limitRetries; attempt++) {
          log(`[${round}/${o.k}] ${task.id} · ${arm}${attempt ? ` (try ${attempt + 1})` : ''}`);
          const r = await once(task, arm, round);
          if (r.left_out !== 'provider-limit' && r.left_out !== 'not-started') break;
          if (attempt === o.limitRetries) break;
          const ms =
            Math.min(r.provider_limit?.retry_after_ms ?? 10 * 60_000, o.maxWaitMinutes * 60_000) +
            15_000;
          log(`  waiting ${Math.round(ms / 60_000)} min for the provider limit to reset`);
          await wait(ms);
        }
      }
  session.finished = new Date().toISOString();
  result.meta.finished = session.finished;
  save();
  if (kit && !o.keep) rmSync(kit.dir, { recursive: true, force: true, maxRetries: 3 });
  log(`\nResults: ${join(o.out, `${id}.md`)}`);
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runBench(parseArgs(process.argv.slice(2))).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
