// GENERATED from packages/server/src/hooks/state.ts by vibelane. Do not edit.
// Pure module (Node built-ins only): shared by the MCP server and the agent hooks.
// Keeps a tiny per-project state file OUTSIDE the project, so the server never writes into it:
//   ~/.vibelane/state/<hash of project path>.json
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
function normalize(dir) {
    let p = resolve(dir);
    try {
        p = realpathSync(p);
    }
    catch {
        // keep the resolved path
    }
    return process.platform === 'win32' ? p.toLowerCase() : p;
}
export function stateFile(projectDir) {
    const base = process.env.VIBELANE_STATE_DIR ?? join(homedir(), '.vibelane', 'state');
    const id = createHash('sha256').update(normalize(projectDir)).digest('hex').slice(0, 16);
    return join(base, `${id}.json`);
}
export function readState(projectDir) {
    try {
        return JSON.parse(readFileSync(stateFile(projectDir), 'utf8'));
    }
    catch {
        return {};
    }
}
/** Merges a change into the state file. Never throws: hooks and tools must not fail because of it. */
export function updateState(projectDir, change) {
    try {
        const file = stateFile(projectDir);
        const next = change(readState(projectDir));
        mkdirSync(join(file, '..'), { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        writeFileSync(tmp, JSON.stringify(next));
        renameSync(tmp, file);
    }
    catch {
        // state is a convenience; ignore write problems
    }
}
/** Files that do not need checks after a change (notes, specs, plans). */
export function isCodeFile(path) {
    return !/\.(md|mdx|txt|rst)$/i.test(path);
}
