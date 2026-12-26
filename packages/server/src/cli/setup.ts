import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmdirSync, rmSync, unlinkSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { VERSION } from '../version.js';
import { confirm, json, readJson, readText, writeNew } from './io.js';
import { m } from './messages.js';
import { antigravityHooks, claudeCodexHooks, hookScripts } from './platform.js';
import {
  AGENTS_END,
  AGENTS_FILE,
  AGENTS_SECTION,
  AGENTS_START,
  CI_MARK,
  CI_WORKFLOW,
  GIT_HOOK_MARK,
  gitHookScript,
} from './templates.js';

export const PLATFORMS = ['claude', 'codex', 'antigravity'] as const;
type Platform = (typeof PLATFORMS)[number];

const OUR_SCRIPT = '.vibelane/hooks/agent-hook.mjs';
const MANIFEST = '.vibelane/installed.json';
const GIT_HOOKS = ['pre-commit', 'pre-push'] as const;

export interface Manifest {
  version: string;
  files: { path: string; sha256: string }[];
  merged: string[];
  gitHooks: string[];
  agentsMd?: 'file' | 'section';
}

interface Change {
  path: string;
  action: 'create' | 'update' | 'skip';
  note?: string;
  apply?: (man: Manifest) => void;
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const posix = (p: string) => p.split('\\').join('/');

type HookMap = Record<string, { matcher?: string; hooks?: { command?: string }[] }[]>;

/** Removes our entries from a Claude/Codex hooks map; keeps everything else. */
export function stripOurHooks(hooks: HookMap): HookMap {
  const out: HookMap = {};
  for (const [event, groups] of Object.entries(hooks)) {
    const kept = groups.filter(
      (g) => !(g.hooks ?? []).some((h) => h.command?.includes(OUR_SCRIPT)),
    );
    if (kept.length) out[event] = kept;
  }
  return out;
}

function mergeClaudeCodex(data: Record<string, unknown>, script: string): Record<string, unknown> {
  const ours = claudeCodexHooks(script).hooks as unknown as HookMap;
  const current = stripOurHooks((data.hooks ?? {}) as HookMap);
  for (const [event, groups] of Object.entries(ours))
    current[event] = [...(current[event] ?? []), ...groups];
  return { ...data, hooks: current };
}

function gitPath(dir: string, args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

export function planSetup(dir: string, platforms: readonly Platform[]): Change[] {
  const changes: Change[] = [];
  const add = (path: string, text: string) => (man: Manifest) => {
    writeNew(join(dir, path), text);
    man.files = man.files.filter((f) => f.path !== path).concat({ path, sha256: sha(text) });
  };

  // 1. hook scripts (our own folder)
  for (const [name, text] of Object.entries(hookScripts())) {
    const path = `.vibelane/hooks/${name}`;
    const current = readText(join(dir, path));
    if (current !== text)
      changes.push({
        path,
        action: current === null ? 'create' : 'update',
        apply: add(path, text),
      });
  }

  // 2. AGENTS.md
  const agents = readText(join(dir, 'AGENTS.md'));
  if (agents === null) {
    changes.push({
      path: 'AGENTS.md',
      action: 'create',
      apply: (man) => (add('AGENTS.md', AGENTS_FILE)(man), (man.agentsMd = 'file')),
    });
  } else if (!agents.includes(AGENTS_START)) {
    changes.push({
      path: 'AGENTS.md',
      action: 'update',
      note: 'vibelane section',
      apply: (man) => {
        writeNew(join(dir, 'AGENTS.md'), `${agents.replace(/\s*$/, '')}\n\n${AGENTS_SECTION}`);
        man.agentsMd ??= 'section';
      },
    });
  } else {
    // Sections written before 0.1.1 tell the agent to run vibelane through npx (see self.ts).
    const end = agents.indexOf(AGENTS_END);
    const start = agents.indexOf(AGENTS_START);
    const old = agents.slice(start, end < 0 ? undefined : end);
    const safe = old.replace(/npx (-y )?vibelane/g, 'vibelane');
    if (safe !== old)
      changes.push({
        path: 'AGENTS.md',
        action: 'update',
        note: 'vibelane section',
        apply: () =>
          writeNew(
            join(dir, 'AGENTS.md'),
            agents.slice(0, start) + safe + (end < 0 ? '' : agents.slice(end)),
          ),
      });
  }

  // 3. agent hooks
  const jsonChange = (
    path: string,
    merge: (d: Record<string, unknown>) => Record<string, unknown>,
  ) => {
    let data: Record<string, unknown> | null;
    try {
      data = readJson(join(dir, path));
    } catch {
      changes.push({ path, action: 'skip', note: m('setupBroken', { file: path }) });
      return;
    }
    const next = merge(data ?? {});
    if (data && JSON.stringify(next) === JSON.stringify(data)) return;
    changes.push({
      path,
      action: data ? 'update' : 'create',
      apply: (man) => {
        writeNew(join(dir, path), json(next));
        if (!man.merged.includes(path)) man.merged.push(path);
      },
    });
  };
  if (platforms.includes('claude'))
    jsonChange('.claude/settings.json', (d) =>
      mergeClaudeCodex(d, `\${CLAUDE_PROJECT_DIR}/${OUR_SCRIPT}`),
    );
  if (platforms.includes('codex'))
    jsonChange('.codex/hooks.json', (d) => mergeClaudeCodex(d, posix(join(dir, OUR_SCRIPT))));
  if (platforms.includes('antigravity'))
    jsonChange('.agents/hooks.json', (d) => ({ ...d, ...antigravityHooks(`./${OUR_SCRIPT}`) }));

  // 4. git hooks
  const hooksPathSetting = gitPath(dir, ['config', '--get', 'core.hooksPath']);
  const hooksDir = gitPath(dir, ['rev-parse', '--git-path', 'hooks']);
  for (const name of GIT_HOOKS) {
    if (!hooksDir) {
      changes.push({ path: `.git/hooks/${name}`, action: 'skip', note: m('setupNoGit') });
      continue;
    }
    if (hooksPathSetting) {
      changes.push({
        path: `${hooksPathSetting}/${name}`,
        action: 'skip',
        note: m('setupHooksPath', { path: hooksPathSetting, hook: name }),
      });
      continue;
    }
    const abs = isAbsolute(hooksDir) ? join(hooksDir, name) : join(dir, hooksDir, name);
    const rel = posix(relative(dir, abs));
    const current = readText(abs);
    const text = gitHookScript(name);
    if (current === text) continue;
    if (current !== null && !current.includes(GIT_HOOK_MARK)) {
      changes.push({ path: rel, action: 'skip', note: m('setupForeignHook') });
      continue;
    }
    changes.push({
      path: rel,
      action: current === null ? 'create' : 'update',
      apply: (man) => {
        writeNew(abs, text);
        try {
          execFileSync('git', ['update-index', '--chmod=+x', '--', rel], {
            cwd: dir,
            stdio: 'ignore',
          });
        } catch {
          // not tracked: fine
        }
        if (process.platform !== 'win32') execFileSync('chmod', ['755', abs]);
        if (!man.gitHooks.includes(rel)) man.gitHooks.push(rel);
      },
    });
  }

  // 5. keep .env out of git
  const gi = readText(join(dir, '.gitignore'));
  if (gi === null || !/^\/?\.env\s*$/m.test(gi)) {
    changes.push({
      path: '.gitignore',
      action: gi === null ? 'create' : 'update',
      note: '.env',
      apply: () =>
        writeNew(
          join(dir, '.gitignore'),
          `${gi ? `${gi.replace(/\s*$/, '')}\n\n` : ''}# secrets (added by vibelane)\n.env\n.env.*\n!.env.example\n`,
        ),
    });
  }

  // 6. CI workflow
  const ciPath = '.github/workflows/vibelane.yml';
  const ci = readText(join(dir, ciPath));
  if (ci === null || (ci !== CI_WORKFLOW && ci.startsWith(CI_MARK))) {
    changes.push({
      path: ciPath,
      action: ci === null ? 'create' : 'update',
      apply: add(ciPath, CI_WORKFLOW),
    });
  } else if (ci !== CI_WORKFLOW) {
    changes.push({ path: ciPath, action: 'skip', note: m('setupForeignHook') });
  }
  return changes;
}

export function readManifest(dir: string): Manifest | null {
  try {
    return JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8')) as Manifest;
  } catch {
    return null;
  }
}

function printPlan(changes: Change[], log: (s: string) => void) {
  for (const c of changes)
    log(`  ${m(c.action).padEnd(10)} ${c.path}${c.note ? `  (${c.note})` : ''}`);
}

export interface SetupOptions {
  dir: string;
  yes: boolean;
  platforms?: readonly Platform[];
  log?: (s: string) => void;
}

export async function setup(o: SetupOptions): Promise<number> {
  const log = o.log ?? console.log;
  const changes = planSetup(o.dir, o.platforms ?? PLATFORMS);
  log(m('setupPlan', { dir: o.dir }));
  if (changes.every((c) => c.action === 'skip')) {
    printPlan(changes, log);
    log(m('doctorAllGood'));
    return 0;
  }
  printPlan(changes, log);
  if (!(await confirm(m('setupAsk'), o.yes))) {
    log(process.stdin.isTTY ? m('setupCancelled') : m('setupNoTty'));
    return o.yes ? 0 : 1;
  }
  const man: Manifest = readManifest(o.dir) ?? {
    version: VERSION,
    files: [],
    merged: [],
    gitHooks: [],
  };
  man.version = VERSION;
  for (const c of changes) c.apply?.(man);
  writeNew(join(o.dir, MANIFEST), json(man));
  log(m('setupDone'));
  return 0;
}

export async function uninstall(o: {
  dir: string;
  yes: boolean;
  log?: (s: string) => void;
}): Promise<number> {
  const log = o.log ?? console.log;
  const man = readManifest(o.dir);
  if (!man) {
    log(m('uninstallNothing'));
    return 0;
  }
  log(m('uninstallPlan'));
  const items = [...man.files.map((f) => f.path), ...man.merged, ...man.gitHooks, MANIFEST];
  for (const p of items) log(`  ${p}`);
  if (!(await confirm(m('uninstallAsk'), o.yes))) {
    log(m('uninstallNoTty'));
    return 1;
  }
  for (const f of man.files) {
    if (f.path === 'AGENTS.md') continue; // handled below: only our section is removed
    const abs = join(o.dir, f.path);
    const text = readText(abs);
    if (text === null) continue;
    if (sha(text) !== f.sha256) log(m('uninstallKept', { file: f.path }));
    else unlinkSync(abs);
  }
  // AGENTS.md: take our section out; delete the file only if nothing else is left.
  const agents = readText(join(o.dir, 'AGENTS.md'));
  if (agents?.includes(AGENTS_START) && agents.includes(AGENTS_END)) {
    const rest = agents
      .replace(new RegExp(`\\n*${AGENTS_START}[\\s\\S]*?${AGENTS_END}\\n?`), '\n')
      .replace(/\s*$/, '\n');
    if (man.agentsMd === 'file' && rest.trim() === '# Instructions for coding agents')
      unlinkSync(join(o.dir, 'AGENTS.md'));
    else writeNew(join(o.dir, 'AGENTS.md'), rest);
  }
  for (const path of man.merged) {
    const abs = join(o.dir, path);
    let data: Record<string, unknown> | null;
    try {
      data = readJson(abs);
    } catch {
      log(m('uninstallKept', { file: path }));
      continue;
    }
    if (!data) continue;
    if (path === '.agents/hooks.json') delete data['vibelane-guard'];
    else {
      const hooks = stripOurHooks((data.hooks ?? {}) as HookMap);
      if (Object.keys(hooks).length) data.hooks = hooks;
      else delete data.hooks;
    }
    if (Object.keys(data).length === 0) unlinkSync(abs);
    else writeNew(abs, json(data));
  }
  for (const rel of man.gitHooks) {
    const abs = join(o.dir, rel);
    if (readText(abs)?.includes(GIT_HOOK_MARK)) unlinkSync(abs);
  }
  rmSync(join(o.dir, MANIFEST), { force: true });
  for (const d of [
    '.vibelane/hooks',
    '.vibelane',
    '.claude',
    '.codex',
    '.agents',
    '.github/workflows',
    '.github',
  ]) {
    try {
      rmdirSync(join(o.dir, d)); // only when empty: files the person changed stay
    } catch {
      // not empty or missing
    }
  }
  log(m('uninstallDone'));
  return 0;
}
