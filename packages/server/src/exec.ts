import { execFile, spawn } from 'node:child_process';

export interface RunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  notFound: boolean;
}

export interface RunOptions {
  cwd: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  maxBuffer?: number;
}

const WINDOWS_SHIMS = new Set(['npm', 'npx', 'pnpm', 'yarn', 'bun', 'corepack']);
const SAFE_SHIM_ARG = /^[A-Za-z0-9:._@/=-]+$/;

/**
 * Builds the real executable and argument list. Package managers are .cmd shims on Windows, which
 * Node can only start through cmd.exe; for those, every argument must match a strict pattern so
 * nothing the user typed can reach the shell.
 */
export function resolveCommand(command: string, args: string[]): { file: string; args: string[] } {
  if (process.platform === 'win32' && WINDOWS_SHIMS.has(command)) {
    for (const a of args) {
      if (!SAFE_SHIM_ARG.test(a)) throw new Error(`unsafe argument for ${command}: ${a}`);
    }
    return { file: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', command, ...args] };
  }
  return { file: command, args };
}

function killTree(pid: number | undefined): void {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/pid', String(pid), '/T', '/F'], () => undefined);
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    // already gone
  }
}

/** Runs a program without a shell, with a timeout that also kills child processes. */
export function run(command: string, args: string[], opts: RunOptions): Promise<RunResult> {
  const { file, args: finalArgs } = resolveCommand(command, args);
  const maxBuffer = opts.maxBuffer ?? 512 * 1024;
  const started = Date.now();
  return new Promise((resolvePromise) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    const append = (current: string, chunk: Buffer): string => {
      const next = current + chunk.toString('utf8');
      return next.length > maxBuffer ? next.slice(-maxBuffer) : next;
    };
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      CI: '1',
      FORCE_COLOR: '0',
      NO_COLOR: '1',
      ...opts.env,
    };
    // Set by a parent `node --test`; inherited, it makes the project's own `node --test` report to
    // that parent and exit 0 even when its tests fail.
    delete env.NODE_TEST_CONTEXT;
    const child = spawn(file, finalArgs, {
      cwd: opts.cwd,
      env,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          killTree(child.pid);
        }, opts.timeoutMs)
      : undefined;
    child.stdout.on('data', (c: Buffer) => (stdout = append(stdout, c)));
    child.stderr.on('data', (c: Buffer) => (stderr = append(stderr, c)));
    const finish = (exitCode: number | null, notFound: boolean): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolvePromise({
        exitCode,
        stdout,
        stderr,
        durationMs: Date.now() - started,
        timedOut,
        notFound,
      });
    };
    child.on('error', (err: NodeJS.ErrnoException) => finish(null, err.code === 'ENOENT'));
    child.on('close', (code) => finish(code, false));
  });
}

/** True when a program can be started (it is on PATH). */
export async function hasProgram(
  command: string,
  versionArg = '--version',
): Promise<string | null> {
  const r = await run(command, [versionArg], { cwd: process.cwd(), timeoutMs: 10_000 });
  if (r.notFound || r.exitCode !== 0) return null;
  return (r.stdout || r.stderr).trim().split('\n')[0] ?? '';
}
