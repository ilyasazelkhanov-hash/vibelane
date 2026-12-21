// Builds one isolated run: a private home folder (so the agent never sees the person's own
// settings, keys or instructions) with the task's SPEC.md inside, plus the kit for the "kit" arm.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const VIBELANE_BIN = join(REPO, 'packages', 'server', 'dist', 'bin.js');

export function prepare(task, arm, { base = tmpdir() } = {}) {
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
    // Exactly what a person gets: `vibelane setup` (AGENTS.md, hooks, CI), the skills and the MCP server.
    execFileSync(process.execPath, [VIBELANE_BIN, 'setup', '--yes', '--dir', ws, '--lang', 'en'], {
      stdio: 'ignore',
      env: { ...process.env, VIBELANE_STATE_DIR: join(home, 'state', 'vibelane') },
    });
    cpSync(join(REPO, 'skills'), join(ws, '.opencode', 'skills'), { recursive: true });
    const config = {
      $schema: 'https://opencode.ai/config.json',
      mcp: {
        servers: {
          vibelane: {
            type: 'local',
            command: [process.execPath, VIBELANE_BIN],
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

/** Environment for the agent: the private home and no keys from the person's environment. */
export function isolatedEnv(home) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH|OPENCODE|ANTHROPIC|OPENAI|GEMINI/i.test(k))
      continue;
    if (k === 'NODE_TEST_CONTEXT') continue;
    env[k] = v;
  }
  return {
    ...env,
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
