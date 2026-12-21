// Grades a finished workspace: hidden acceptance tests (the agent never saw them), the project's
// own tests, and vibelane's offline security scan. Nothing here is graded by a model.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './workspace.mjs';

/** The environment for child test runs, without the parent test runner's marker. */
function childEnv(extra) {
  const env = { ...process.env, ...extra };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

/** Parses top-level TAP lines ("ok 1 - name" / "not ok 2 - name"). */
export function parseTap(text) {
  const results = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^(not ok|ok) \d+ - (.*?)(?: # (SKIP|TODO).*)?$/.exec(line);
    if (m) results.push({ name: m[2], passed: m[1] === 'ok' });
  }
  return results;
}

function hiddenTests(task, ws) {
  const file = join(task.dir, 'hidden', 'acceptance.test.mjs');
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', file], {
    env: childEnv({ WORKSPACE: ws }),
    encoding: 'utf8',
    timeout: 5 * 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const tests = parseTap(r.stdout ?? '');
  return {
    total: tests.length,
    passed: tests.filter((t) => t.passed).length,
    failed: tests.filter((t) => !t.passed).map((t) => t.name),
    security_failed: tests.filter((t) => !t.passed && /security/i.test(t.name)).length,
  };
}

function ownTests(ws) {
  if (!existsSync(join(ws, 'package.json')))
    return { ran: false, passed: false, note: 'no package.json' };
  // A constant command; on Windows npm is a .cmd file and needs the shell.
  const r = spawnSync(
    process.platform === 'win32' ? 'npm test' : 'npm',
    process.platform === 'win32' ? [] : ['test'],
    {
      cwd: ws,
      env: childEnv({ CI: '1' }),
      encoding: 'utf8',
      shell: process.platform === 'win32',
      timeout: 5 * 60_000,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  return {
    ran: true,
    passed: r.status === 0,
    exit_code: r.status,
    tail: `${r.stdout ?? ''}${r.stderr ?? ''}`.slice(-600),
  };
}

// The scanner comes from the packed kit when there is one, so rebuilding the repository during a
// long run cannot change it halfway.
async function scan(ws, kitDir) {
  const { scanProject } = await import(
    pathToFileURL(
      kitDir
        ? join(kitDir, 'node_modules', 'vibelane', 'dist', 'tools', 'security_scan.js')
        : join(REPO, 'packages', 'server', 'dist', 'tools', 'security_scan.js'),
    ).href
  );
  const prev = process.env.VIBELANE_SEMGREP;
  process.env.VIBELANE_SEMGREP = 'off';
  try {
    const out = await scanProject(ws, ws, { parts: ['secrets', 'code', 'rls'] });
    const all = [...(out.secrets?.findings ?? []), ...(out.code?.findings ?? [])].filter(
      (f) => !/node_modules/.test(f.file),
    );
    return {
      verdict: out.verdict,
      high: all.filter((f) => f.severity === 'high' || f.severity === 'critical').length,
      findings: all.slice(0, 20).map((f) => `${f.severity} ${f.file}:${f.line} ${f.rule}`),
    };
  } finally {
    if (prev === undefined) delete process.env.VIBELANE_SEMGREP;
    else process.env.VIBELANE_SEMGREP = prev;
  }
}

/** Files the agent changed, from git in the workspace (for the record, not for scoring). */
function changedFiles(ws) {
  try {
    return execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], {
      cwd: ws,
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean)
      .filter((l) => !/node_modules\//.test(l)).length;
  } catch {
    return null;
  }
}

export async function grade(task, ws, { kitDir } = {}) {
  const acceptance = hiddenTests(task, ws);
  return {
    acceptance,
    own_tests: ownTests(ws),
    scan: await scan(ws, kitDir),
    files_changed: changedFiles(ws),
    passed: acceptance.total > 0 && acceptance.passed === acceptance.total,
  };
}
