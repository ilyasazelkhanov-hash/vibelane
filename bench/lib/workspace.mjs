// Builds one isolated run: a private home folder (so the agent never sees the person's own
// settings, keys or instructions) with the task's SPEC.md inside, plus the kit for the "kit" arm.
// Nothing the agent can see points back at this repository: it holds the hidden tests and the
// reference solutions. A run that still reaches the repository is marked as contaminated.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const VIBELANE_BIN = join(REPO, 'packages', 'server', 'dist', 'bin.js');

const norm = (s) => String(s).replace(/\\\\/g, '/').replace(/\\/g, '/').toLowerCase();

/** True when a text mentions this repository's folder (any slash style, any case). */
export function mentionsRepo(text, repo = REPO) {
  return norm(text).includes(norm(repo));
}

/**
 * The kit as a person installs it: the packed npm package with its production dependencies,
 * in a folder outside the repository. Built once per bench run; needs the npm registry.
 */
export function buildKitBundle({ base = tmpdir(), log } = {}) {
  const dir = mkdtempSync(join(base, 'vibelane-bench-kit-'));
  log?.('Packing the kit outside the repository (npm pack + npm install)…');
  // npm through Node itself where possible: no shell, so no argument is ever re-parsed.
  const npmCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const npm = (args, cwd) =>
    existsSync(npmCli)
      ? execFileSync(process.execPath, [npmCli, ...args], {
          cwd,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      : execFileSync('npm', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  npm(['pack', '--silent', '--pack-destination', dir], join(REPO, 'packages', 'server'));
  const tarball = readdirSync(dir).find((f) => f.endsWith('.tgz'));
  if (!tarball) throw new Error('npm pack made no package');
  writeFileSync(join(dir, 'package.json'), '{ "private": true }\n');
  npm(
    ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', `./${tarball}`],
    dir,
  );
  const bin = join(dir, 'node_modules', 'vibelane', 'dist', 'bin.js');
  if (!existsSync(bin)) throw new Error(`The packed kit has no ${bin}`);
  cpSync(join(REPO, 'skills'), join(dir, 'skills'), { recursive: true });
  return { dir, bin, skills: join(dir, 'skills') };
}

export function prepare(task, arm, { base = tmpdir(), kit } = {}) {
  const home = mkdtempSync(join(base, `vibelane-bench-${task.id}-${arm}-`));
  const ws = join(home, 'work', task.id);
  mkdirSync(ws, { recursive: true });
  for (const d of ['data', 'config', 'cache', 'state'])
    mkdirSync(join(home, d), { recursive: true });
  cpSync(join(task.dir, 'SPEC.md'), join(ws, 'SPEC.md'));
  const git = (...args) => execFileSync('git', args, { cwd: ws, stdio: 'ignore' });
  git('init', '--quiet');
  git('config', 'user.name', 'bench');
  git('config', 'user.email', 'bench@example.invalid');

  if (arm === 'kit') {
    const bin = kit?.bin ?? VIBELANE_BIN;
    const skills = kit?.skills ?? join(REPO, 'skills');
    // Exactly what a person gets: `vibelane setup` (AGENTS.md, hooks, CI), the skills and the MCP server.
    execFileSync(process.execPath, [bin, 'setup', '--yes', '--dir', ws, '--lang', 'en'], {
      cwd: ws,
      stdio: 'ignore',
      env: { ...isolatedEnv(home, ws), VIBELANE_STATE_DIR: join(home, 'state', 'vibelane') },
    });
    cpSync(skills, join(ws, '.opencode', 'skills'), { recursive: true });
    const config = {
      $schema: 'https://opencode.ai/config.json',
      mcp: {
        servers: {
          vibelane: {
            type: 'local',
            command: [process.execPath, bin],
            environment: {
              VIBELANE_PROJECT_ROOT: ws,
              VIBELANE_STATE_DIR: join(home, 'state', 'vibelane'),
              VIBELANE_LANG: 'en',
            },
          },
        },
      },
    };
    writeFileSync(join(ws, 'opencode.json'), `${JSON.stringify(config, null, 2)}\n`);
  }
  git('add', '-A');
  git('commit', '--quiet', '--allow-empty', '-m', 'bench start');
  return { home, ws };
}

/**
 * Environment for the agent: the private home, the workspace as the current folder, no keys
 * from the person's environment, and nothing that points at this repository.
 * (opencode takes its project folder from PWD when it is set, not from the process folder.)
 */
export function isolatedEnv(home, ws = home, source = process.env) {
  const env = {};
  for (const [k, v] of Object.entries(source)) {
    if (/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH|OPENCODE|ANTHROPIC|OPENAI|GEMINI/i.test(k))
      continue;
    if (/^(npm_|INIT_CWD$|OLDPWD$|PWD$|NODE_TEST_CONTEXT$)/i.test(k)) continue;
    if (/^path$/i.test(k)) {
      env[k] = String(v)
        .split(delimiter)
        .filter((p) => !mentionsRepo(p))
        .join(delimiter);
      continue;
    }
    if (mentionsRepo(v)) continue;
    env[k] = v;
  }
  return {
    ...env,
    PWD: ws,
    HOME: home,
    USERPROFILE: home,
    XDG_DATA_HOME: join(home, 'data'),
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_CACHE_HOME: join(home, 'cache'),
    XDG_STATE_HOME: join(home, 'state'),
    OPENCODE_DISABLE_CLAUDE_CODE_PROMPT: '1',
    VIBELANE_SEMGREP: 'off',
  };
}
