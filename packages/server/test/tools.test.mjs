import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolveCommand } from '../dist/exec.js';
import { redact } from '../dist/redact.js';
import { connect, fake, gitInit, tmpProject } from './helpers.mjs';

async function withProject(files, fn) {
  const p = tmpProject(files);
  const s = await connect(p.dir);
  try {
    await fn(s, p.dir);
  } finally {
    await s.close();
    p.cleanup();
  }
}

test('start describes an empty folder and gives a next step', () =>
  withProject({}, async (s) => {
    const r = await s.call('start');
    assert.equal(r.isError, undefined);
    assert.deepEqual(r.structuredContent.stack, []);
    assert.match(r.structuredContent.next_step, /empty/);
  }));

test('start detects a framework, package manager and checks', () =>
  withProject(
    {
      'package.json': JSON.stringify({
        name: 'shop',
        scripts: { lint: 'x', test: 'echo "Error: no test specified" && exit 1', build: 'x' },
        dependencies: { next: '1', react: '1' },
      }),
      'pnpm-lock.yaml': '',
      'tsconfig.json': '{}',
    },
    async (s) => {
      const o = (await s.call('start')).structuredContent;
      assert.deepEqual(o.stack, ['TypeScript', 'Next.js', 'React']);
      assert.equal(o.package_manager, 'pnpm');
      assert.deepEqual(
        o.checks_available,
        ['lint', 'build'],
        'the npm placeholder test script is not a check',
      );
    },
  ));

test('paths outside the project are rejected', () =>
  withProject({}, async (s) => {
    for (const [tool, args] of [
      ['run_checks', { path: '..' }],
      ['security_scan', { path: '../../etc' }],
      ['run_checks', { path: process.platform === 'win32' ? 'C:\\Windows' : '/etc' }],
    ]) {
      const r = await s.call(tool, args);
      assert.equal(r.isError, true, `${tool} ${args.path}`);
      assert.equal(r.structuredContent.error.code, 'path_outside_project');
      assert.ok(r.structuredContent.error.next_step.length > 10, 'error has a next step');
    }
  }));

test('a link that points outside the project is rejected', () =>
  withProject({}, async (s, dir) => {
    const outside = tmpProject({ 'secret.txt': 'x' });
    try {
      symlinkSync(
        outside.dir,
        join(dir, 'escape'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );
      const r = await s.call('run_checks', { path: 'escape' });
      assert.equal(r.isError, true);
      assert.equal(r.structuredContent.error.code, 'path_outside_project');
    } finally {
      outside.cleanup();
    }
  }));

test('run_checks reports a missing folder clearly', () =>
  withProject({}, async (s) => {
    const r = await s.call('run_checks', { path: 'nope' });
    assert.equal(r.structuredContent.error.code, 'path_not_found');
  }));

test('run_checks says when there is nothing to run', () =>
  withProject({}, async (s) => {
    const o = (await s.call('run_checks')).structuredContent;
    assert.equal(o.status, 'nothing_to_run');
    assert.match(o.next_step, /scripts/);
  }));

test('run_checks runs project scripts and reports the failure', () =>
  withProject(
    {
      'package.json': JSON.stringify({
        scripts: {
          lint: 'node -e "console.log(\'lint ok\')"',
          test: 'node -e "console.error(\'boom: 1 failing\');process.exit(1)"',
        },
      }),
    },
    async (s) => {
      const o = (await s.call('run_checks')).structuredContent;
      assert.equal(o.status, 'failed');
      assert.deepEqual(
        o.results.map((r) => [r.name, r.passed]),
        [
          ['lint', true],
          ['test', false],
        ],
      );
      assert.match(o.results[1].output_tail, /boom: 1 failing/);
      assert.match(o.next_step, /test/);
    },
  ));

test('run_checks returns a job_id for long runs and the result on poll', () =>
  withProject(
    { 'package.json': JSON.stringify({ scripts: { build: 'node -e "setTimeout(()=>{},1500)"' } }) },
    async (s) => {
      const first = (await s.call('run_checks', { wait_seconds: 0 })).structuredContent;
      assert.equal(first.status, 'running');
      assert.match(first.job_id, /^job_/);
      const done = (await s.call('run_checks', { job_id: first.job_id, wait_seconds: 60 }))
        .structuredContent;
      assert.equal(done.status, 'passed');
      const unknown = await s.call('run_checks', { job_id: 'job_missing' });
      assert.equal(unknown.structuredContent.error.code, 'unknown_job');
    },
  ));

test('security_scan finds secrets, masks them and knows git-ignored files', () => {
  const token = fake.github();
  const files = {
    'src/config.js': `export const token = "${token}";\n`,
    '.env': `AWS_KEY=${fake.aws()}\n`,
    '.gitignore': '.env\n',
    'src/ok.js':
      'const key = process.env.API_KEY;\nconst password = "your-password-here-please";\n',
  };
  return withProject(files, async (s, dir) => {
    gitInit(dir);
    const r = await s.call('security_scan', { scan: ['secrets'] });
    const o = r.structuredContent;
    assert.equal(o.verdict, 'blocked');
    // Lines look like "high src/config.js:1 github-token ghp_…ab".
    const byFile = Object.fromEntries(
      o.parts.secrets.items.map((line) => {
        const [severity, where, rule] = line.split(' ');
        return [where.split(':')[0], { severity, rule, line }];
      }),
    );
    assert.equal(byFile['src/config.js'].rule, 'github-token');
    assert.equal(byFile['src/config.js'].severity, 'high');
    assert.match(byFile['.env'].line, /\(git-ignored\)$/);
    assert.equal(byFile['.env'].severity, 'low');
    assert.equal(byFile['src/ok.js'], undefined, 'placeholders and env reads are not secrets');
    assert.ok(!JSON.stringify(r).includes(token), 'the secret value never leaves the server');
  });
});

test('security_scan skips dependencies without a lock file and says why', () =>
  withProject({ 'index.js': 'console.log(1)\n' }, async (s) => {
    const o = (await s.call('security_scan')).structuredContent;
    assert.equal(o.verdict, 'ok');
    assert.equal(o.parts.dependencies.status, 'skipped');
    assert.ok(o.parts.dependencies.note);
  }));

test('checkpoint needs git and says how to start', () =>
  withProject({ 'a.txt': '1' }, async (s) => {
    const r = await s.call('checkpoint', { action: 'save' });
    assert.equal(r.structuredContent.error.code, 'not_a_git_repo');
    assert.match(r.structuredContent.error.next_step, /init_git=true/);
  }));

test('checkpoint save, change, restore with confirmation', () =>
  withProject({ 'a.txt': 'one', '.gitignore': 'node_modules/\n' }, async (s, dir) => {
    const saved = (await s.call('checkpoint', { action: 'save', message: 'first', init_git: true }))
      .structuredContent;
    assert.equal(saved.saved, true);
    assert.equal(
      (await s.call('checkpoint', { action: 'save' })).structuredContent.saved,
      false,
      'no changes, no new checkpoint',
    );

    writeFileSync(join(dir, 'a.txt'), 'two');
    writeFileSync(join(dir, 'new.txt'), 'added later');
    mkdirSync(join(dir, 'node_modules'));
    writeFileSync(join(dir, 'node_modules', 'dep.js'), 'kept');

    const refused = await s.call('checkpoint', { action: 'restore', id: saved.id });
    assert.equal(refused.structuredContent.error.code, 'confirmation_required');
    assert.equal(
      readFileSync(join(dir, 'a.txt'), 'utf8'),
      'two',
      'nothing changed without confirmation',
    );

    const restored = (
      await s.call('checkpoint', { action: 'restore', id: saved.id, confirm: true })
    ).structuredContent;
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'one');
    assert.equal(existsSync(join(dir, 'new.txt')), false);
    assert.equal(
      existsSync(join(dir, 'node_modules', 'dep.js')),
      true,
      'ignored folders are left alone',
    );
    assert.equal(restored.files_removed, 1);

    const list = (await s.call('checkpoint', { action: 'list' })).structuredContent.checkpoints;
    assert.deepEqual(list.map((c) => c.id).sort(), [saved.id, restored.safety_checkpoint].sort());
    const staged = execFileSync('git', ['diff', '--cached', '--name-only'], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(staged, '', "the person's staging area is untouched");
    const branches = execFileSync('git', ['branch', '--list'], { cwd: dir, encoding: 'utf8' });
    assert.equal(branches, '', 'no commits on branches');
  }));

test('checkpoint rejects a bad id', () =>
  withProject({ 'a.txt': '1' }, async (s, dir) => {
    gitInit(dir);
    const r = await s.call('checkpoint', { action: 'restore', id: '../../HEAD', confirm: true });
    assert.equal(r.structuredContent.error.code, 'unknown_checkpoint');
  }));

test('redact hides credential-like strings', () => {
  const out = redact(`token=${fake.github()} key=${fake.aws()}`);
  assert.ok(!out.includes(fake.github()) && !out.includes(fake.aws()));
});

test(
  'Windows package-manager shims only accept safe arguments',
  { skip: process.platform !== 'win32' },
  () => {
    assert.deepEqual(resolveCommand('npm', ['run', 'build']).args.slice(-3), [
      'npm',
      'run',
      'build',
    ]);
    assert.throws(() => resolveCommand('npm', ['run', 'build & calc']));
    assert.throws(() => resolveCommand('npm', ['run', '"x"']));
  },
);
