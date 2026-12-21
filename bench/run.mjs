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

export async function runBench(o, log = console.log) {
  if (!existsSync(VIBELANE_BIN)) throw new Error('Build first: npm run build');
  const tasks = loadTasks(o.tasks);
  const id = o.id ?? `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}-${o.agent}`;
  const result = {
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
  // Arms alternate inside each round, so a slow hour or a model change hits both arms alike.
  for (let round = 1; round <= o.k; round++)
    for (const task of tasks)
      for (const arm of round % 2 ? o.arms : [...o.arms].reverse()) {
        log(`[${round}/${o.k}] ${task.id} · ${arm}`);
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
        const g = await grade(task, ws);
        const interventions = askedHuman(run.usage.last_text) ? 1 : 0;
        const contaminated = (run.usage.repo_access ?? 0) > 0;
        const record = {
          task: task.id,
          arm,
          round,
          ...g,
          minutes: run.minutes,
          timed_out: run.timed_out,
          exit_code: run.exit_code,
          interventions,
          contaminated,
          usage: { ...run.usage, last_text: run.usage.last_text.slice(-300) },
          note: contaminated
            ? 'touched the bench repository: left out of the numbers'
            : run.timed_out
              ? 'timeout'
              : run.exit_code
                ? `agent exit ${run.exit_code}`
                : '',
        };
        result.runs.push(record);
        log(
          `  ${g.passed ? 'PASS' : 'fail'} acceptance ${g.acceptance.passed}/${g.acceptance.total}, own tests ${g.own_tests.passed ? 'green' : 'red'}, scanner high ${g.scan.high}, ${run.minutes.toFixed(1)} min, ${run.usage.tokens_total} tokens`,
        );
        save();
        if (!o.keep) rmSync(home, { recursive: true, force: true, maxRetries: 3 });
        else log(`  kept: ${ws}`);
      }
  result.meta.finished = new Date().toISOString();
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
