// Pure module (Node built-ins only): shared by the MCP server and the agent hooks.
// Keeps a tiny per-project state file OUTSIDE the project, so the server never writes into it:
//   ~/.vibelane/state/<hash of project path>.json
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export interface ProjectState {
  /** Last time the vibelane MCP server answered a tool call in this project. */
  serverSeenAt?: number;
  /** Last time an agent changed a code file (recorded by the PostToolUse hook). */
  codeChangedAt?: number;
  /** Last run_checks result. */
  checks?: { at: number; status: 'passed' | 'failed' | 'nothing_to_run' };
  /** How many times in a row the Stop hook sent the agent back without new checks. */
  stopBlocks?: number;
}

function normalize(dir: string): string {
  let p = resolve(dir);
  try {
    p = realpathSync(p);
  } catch {
    // keep the resolved path
  }
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

export function stateFile(projectDir: string): string {
  const base = process.env.VIBELANE_STATE_DIR ?? join(homedir(), '.vibelane', 'state');
  const id = createHash('sha256').update(normalize(projectDir)).digest('hex').slice(0, 16);
  return join(base, `${id}.json`);
}

export function readState(projectDir: string): ProjectState {
  try {
    return JSON.parse(readFileSync(stateFile(projectDir), 'utf8')) as ProjectState;
  } catch {
    return {};
  }
}

/** Merges a change into the state file. Never throws: hooks and tools must not fail because of it. */
export function updateState(projectDir: string, change: (s: ProjectState) => ProjectState): void {
  try {
    const file = stateFile(projectDir);
    const next = change(readState(projectDir));
    mkdirSync(join(file, '..'), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(next));
    renameSync(tmp, file);
  } catch {
    // state is a convenience; ignore write problems
  }
}

/** Files that do not need checks after a change (notes, specs, plans). */
export function isCodeFile(path: string): boolean {
  return !/\.(md|mdx|txt|rst)$/i.test(path);
}
