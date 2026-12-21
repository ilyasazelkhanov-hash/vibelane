// Agent adapters. Each one runs a coding agent headless in the workspace and returns usage.
//   opencode — the real run (free OpenCode Zen models work with no account and no key).
//   fake     — a stand-in for the bench's own tests: copies the reference solution.
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, readFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { isolatedEnv, mentionsRepo } from './workspace.mjs';

export const PROMPT = [
  'Build the app described in SPEC.md in this folder, so that every acceptance criterion and the definition of done are met.',
  'No person will answer questions during this run: make reasonable choices yourself, write them down in NOTES.md, and keep working until you are done.',
].join(' ');

/** The opencode program. On Windows the npm launcher is a .cmd file, so find the real binary and skip the shell. */
export function findOpencode(env = process.env) {
  if (env.BENCH_OPENCODE) return env.BENCH_OPENCODE;
  if (process.platform !== 'win32') return 'opencode';
  for (const dir of (env.PATH ?? env.Path ?? '').split(delimiter)) {
    if (!existsSync(join(dir, 'opencode.cmd'))) continue;
    const launcher = readFileSync(join(dir, 'opencode.cmd'), 'utf8');
    const m = /"%dp0%\\([^"]+\.exe)"/.exec(launcher);
    if (m && existsSync(join(dir, m[1]))) return join(dir, m[1]);
  }
  return 'opencode.exe';
}

/**
 * Windows: every process as pid, parent pid and creation time (the time tells a process apart
 * from a later one that got the same pid).
 */
function processTable() {
  const out = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId),$($_.ParentProcessId),$($_.CreationDate.ToFileTimeUtc())" }',
    ],
    { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
  );
  return out
    .trim()
    .split(/\r?\n/)
    .map((l) => l.split(',').map(Number))
    .filter(([pid]) => Number.isFinite(pid))
    .map(([pid, ppid, t]) => ({ pid, ppid, t }));
}

/**
 * Adds to `known` (pid -> creation time) every process started by the root or by a process
 * already known. A child is only taken when it is younger than its parent, so a reused pid
 * of an old process never counts.
 */
export function trackDescendants(table, root, known) {
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of table) {
      if (known.has(p.pid) || p.pid === root.pid) continue;
      const parentTime = p.ppid === root.pid ? root.t : known.get(p.ppid);
      if (parentTime !== undefined && p.t >= parentTime) {
        known.set(p.pid, p.t);
        grew = true;
      }
    }
  }
  return known;
}

/**
 * Follows everything the agent starts, so that nothing it left running (a dev server, a watcher)
 * outlives the run. Windows has no process groups that survive the parent, so it polls.
 */
export function watchProcesses(child) {
  if (process.platform !== 'win32') {
    return {
      stop: () => {
        try {
          process.kill(-child.pid, 'SIGKILL'); // the whole group: spawned with detached
        } catch {
          /* already gone */
        }
      },
    };
  }
  const known = new Map();
  let root = null;
  const poll = () => {
    try {
      const table = processTable();
      root ??= table.find((p) => p.pid === child.pid) ?? null;
      if (root) trackDescendants(table, root, known);
    } catch {
      /* polling is best effort */
    }
  };
  poll();
  const timer = setInterval(poll, 5000);
  return {
    stop: () => {
      clearInterval(timer);
      poll();
      let alive = [];
      try {
        alive = processTable();
      } catch {
        /* nothing to do */
      }
      const left = [child.pid, ...known.keys()].filter((pid) =>
        alive.some((p) => p.pid === pid && (pid === child.pid ? true : p.t === known.get(pid))),
      );
      for (const pid of left)
        try {
          execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
        } catch {
          /* already gone */
        }
      return left.length;
    },
  };
}

/**
 * vibelane tools one tool call used. opencode 2.x calls MCP tools from code inside its
 * `execute` tool (`await tools.vibelane.start()`); a direct call carries the server in its name.
 */
export function kitCalls(part) {
  const name = String(part.name ?? part.tool ?? '');
  const direct = /^vibelane[_.:-](\w+)$/i.exec(name);
  if (direct) return [direct[1]];
  const code = String(part.state?.input?.code ?? part.input?.code ?? '');
  return [...code.matchAll(/tools\.vibelane\.(\w+)\s*\(/g)].map((m) => m[1]);
}

/**
 * The provider's refusal in opencode's JSON event stream, if any: a usage limit or a rate limit.
 * Such a run says nothing about the agent, so the runner leaves it out and tries again later.
 */
export function providerLimit(stdout) {
  for (const line of String(stdout).split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const err = e?.type === 'error' ? e.error : null;
    if (!err) continue;
    if (err.status === 429 || /limit|rate|quota/i.test(`${err.type ?? ''} ${err.message ?? ''}`))
      return {
        type: String(err.type ?? 'error'),
        message: String(err.message ?? '').slice(0, 300),
        retry_after_ms: Number.isFinite(err.retryAfterMs) ? err.retryAfterMs : null,
      };
  }
  return null;
}

/** Tokens, cost and tool calls from opencode's own session database in the private home. */
export async function opencodeUsage(home) {
  const file = join(home, 'data', 'opencode', 'opencode.db');
  const usage = {
    tokens_input: 0,
    tokens_output: 0,
    tokens_reasoning: 0,
    tokens_cache_read: 0,
    tokens_total: 0,
    cost_usd: 0,
    steps: 0,
    tool_calls: 0,
    kit_tool_calls: 0,
    kit_tools: {},
    repo_access: 0,
    tools: {},
    last_text: '',
  };
  if (!existsSync(file)) return usage;
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db
      .prepare("select data from session_message where type = 'assistant' order by seq")
      .all();
    for (const row of rows) {
      const m = JSON.parse(row.data);
      usage.steps++;
      const t = m.tokens ?? {};
      usage.tokens_input += t.input ?? 0;
      usage.tokens_output += t.output ?? 0;
      usage.tokens_reasoning += t.reasoning ?? 0;
      usage.tokens_cache_read += t.cache?.read ?? 0;
      usage.cost_usd += m.cost ?? 0;
      for (const part of m.content ?? []) {
        if (part.type === 'text' && part.text) usage.last_text = part.text;
        if (!/tool/i.test(part.type ?? '')) continue;
        const name = String(part.name ?? part.tool ?? part.toolName ?? 'unknown');
        usage.tool_calls++;
        usage.tools[name] = (usage.tools[name] ?? 0) + 1;
        for (const kit of kitCalls(part)) {
          usage.kit_tool_calls++;
          usage.kit_tools[kit] = (usage.kit_tools[kit] ?? 0) + 1;
        }
        // A tool call that touched this repository could have seen the hidden tests.
        if (mentionsRepo(JSON.stringify(part))) usage.repo_access++;
      }
    }
  } finally {
    db.close();
  }
  usage.tokens_total = usage.tokens_input + usage.tokens_output + usage.tokens_reasoning;
  return usage;
}

export const AGENTS = {
  async opencode({ ws, home, model, timeoutMinutes, log }) {
    const bin = findOpencode();
    const args = ['run', '--auto', '--standalone', '--format', 'json', '-m', model, PROMPT];
    const started = Date.now();
    const child = spawn(bin, args, {
      cwd: ws,
      env: isolatedEnv(home, ws),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    });
    const processes = watchProcesses(child);
    let stderr = '';
    let stdout = '';
    child.stdout.on('data', (d) => (stdout = (stdout + d).slice(-200_000)));
    child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-4000)));
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      log?.(`  timeout after ${timeoutMinutes} min, stopping the agent`);
      processes.stop();
    }, timeoutMinutes * 60_000);
    const code = await new Promise((resolve) => child.on('close', resolve));
    clearTimeout(timer);
    const leftRunning = processes.stop() ?? 0;
    if (leftRunning) log?.(`  stopped ${leftRunning} process(es) the agent left running`);
    const usage = await opencodeUsage(home);
    return {
      exit_code: code,
      timed_out: timedOut,
      minutes: (Date.now() - started) / 60_000,
      usage,
      stderr_tail: stderr.slice(-1000),
      provider_limit: providerLimit(stdout),
      left_running: leftRunning,
      agent: `opencode ${model}`,
    };
  },

  async fake({ ws, task, variant = 'solution' }) {
    const started = Date.now();
    const src = join(task.dir, variant);
    if (existsSync(src)) cpSync(src, ws, { recursive: true });
    return {
      exit_code: 0,
      timed_out: false,
      minutes: (Date.now() - started) / 60_000,
      usage: {
        tokens_input: 0,
        tokens_output: 0,
        tokens_reasoning: 0,
        tokens_cache_read: 0,
        tokens_total: 0,
        cost_usd: 0,
        steps: 0,
        tool_calls: 0,
        kit_tool_calls: 0,
        kit_tools: {},
        repo_access: 0,
        tools: {},
        last_text: 'Done.',
      },
      stderr_tail: '',
      agent: `fake ${variant}`,
    };
  },
};
