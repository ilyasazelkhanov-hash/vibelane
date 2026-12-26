import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { hasProgram } from '../exec.js';
import { findCheckScripts, readPackageJson } from '../project.js';
import { readText } from './io.js';
import { m, type CliKey } from './messages.js';
import { configFile } from './connect.js';
import { readManifest } from './setup.js';

type Level = 'ok' | 'problem' | 'tip';
export interface Finding {
  level: Level;
  text: string;
}

function git(dir: string, args: string[]): { ok: boolean; out: string } {
  try {
    return {
      ok: true,
      out: execFileSync('git', args, {
        cwd: dir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim(),
    };
  } catch {
    return { ok: false, out: '' };
  }
}

export async function diagnose(dir: string, home = homedir()): Promise<Finding[]> {
  const out: Finding[] = [];
  const add = (level: Level, key: CliKey, vars: Record<string, string | number> = {}) =>
    out.push({ level, text: m(key, vars) });

  const major = Number(process.versions.node.split('.')[0]);
  add(major >= 22 ? 'ok' : 'problem', major >= 22 ? 'docNode' : 'docNodeOld', {
    v: process.versions.node,
  });

  const gitInstalled = (await hasProgram('git')) !== null;
  add(gitInstalled ? 'ok' : 'problem', gitInstalled ? 'docGit' : 'docGitMissing');
  if (gitInstalled) {
    const inRepo = git(dir, ['rev-parse', '--is-inside-work-tree']).ok;
    add(inRepo ? 'ok' : 'problem', inRepo ? 'docRepo' : 'docRepoMissing');
    if (inRepo) {
      const tracked = git(dir, ['ls-files', '--', '.env', '.env.local', '.env.production']).out;
      if (tracked) add('problem', 'docEnvTracked');
      else if (git(dir, ['check-ignore', '-q', '--no-index', '.env']).ok)
        add('ok', 'docEnvIgnored');
      else add('problem', 'docEnvNotIgnored');
    }
  }

  const pkg = readPackageJson(dir);
  if (pkg) {
    const checks = Object.keys(findCheckScripts(pkg));
    if (checks.length) add('ok', 'docChecks', { list: checks.join(', ') });
    else add('tip', 'docNoChecks');
  }

  const man = readManifest(dir);
  if (man)
    add('ok', 'docSetup', {
      list:
        [
          man.merged.length ? 'agent hooks' : '',
          man.gitHooks.length ? 'git hooks' : '',
          man.files.some((f) => f.path.includes('workflows')) ? 'CI' : '',
        ]
          .filter(Boolean)
          .join(', ') || 'AGENTS.md',
    });
  else add('problem', 'docNoSetup');

  const connected: string[] = [];
  for (const [client, scope] of [
    ['claude', 'project'],
    ['codex', 'user'],
    ['codex', 'project'],
    ['antigravity', 'user'],
    ['antigravity', 'project'],
  ] as const) {
    const file = configFile(client, scope, dir, home);
    const text = file ? readText(file) : null;
    if (text && /vibelane/.test(text)) {
      connected.push(client);
      // JSON and TOML both keep the command and its arguments next to each other.
      if (/"npx"[\s\S]{0,60}"vibelane(@|")/.test(text))
        add('problem', 'docNpxClient', { client, file: file! });
      else add('ok', 'docClient', { client, file: file! });
    }
  }
  if (!connected.length) add('problem', 'docNoClient');

  const rg = (await hasProgram('rg')) !== null;
  add(rg ? 'ok' : 'tip', rg ? 'docRg' : 'docNoRg');
  return out;
}

export async function doctor(o: {
  dir: string;
  log?: (s: string) => void;
  home?: string;
}): Promise<number> {
  const log = o.log ?? console.log;
  log(m('doctorTitle', { dir: o.dir }));
  const findings = await diagnose(o.dir, o.home);
  const icon = { ok: '  ✓', problem: '  ✗', tip: '  •' };
  for (const f of findings) log(`${icon[f.level]} ${f.text}`);
  const problems = findings.filter((f) => f.level === 'problem').length;
  const tips = findings.filter((f) => f.level === 'tip').length;
  log('');
  log(problems || tips ? m('doctorProblems', { n: problems, t: tips }) : m('doctorAllGood'));
  return problems ? 1 : 0;
}
