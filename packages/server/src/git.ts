import { run, type RunResult } from './exec.js';
import { VibeError } from './errors.js';

const GIT_ENV = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 'vibelane',
  GIT_AUTHOR_EMAIL: 'vibelane@localhost',
  GIT_COMMITTER_NAME: 'vibelane',
  GIT_COMMITTER_EMAIL: 'vibelane@localhost',
};

export async function git(
  cwd: string,
  args: string[],
  env: Record<string, string> = {},
): Promise<RunResult> {
  const r = await run('git', ['-c', 'core.quotepath=off', ...args], {
    cwd,
    timeoutMs: 120_000,
    env: { ...GIT_ENV, ...env },
  });
  if (r.notFound) throw VibeError.of('git_missing', 'gitMissing', 'gitMissingFix');
  return r;
}

/** Runs git and throws with stderr when it fails. */
export async function gitOk(
  cwd: string,
  args: string[],
  env: Record<string, string> = {},
): Promise<string> {
  const r = await git(cwd, args, env);
  if (r.exitCode !== 0)
    throw new Error(`git ${args[0]}: ${(r.stderr || r.stdout).trim().slice(0, 500)}`);
  return r.stdout;
}

export async function isGitRepo(cwd: string): Promise<boolean> {
  try {
    const r = await git(cwd, ['rev-parse', '--is-inside-work-tree']);
    return r.exitCode === 0 && r.stdout.trim() === 'true';
  } catch {
    return false;
  }
}
