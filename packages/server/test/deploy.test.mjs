// Stage 3 "done" criterion: a leaky template is not published, the fixed one is.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  readFileSync,
  realpathSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { connect, gitInit } from './helpers.mjs';
import { makeDeployPreviewTool } from '../dist/tools/deploy_preview.js';
import { costReportTool } from '../dist/tools/cost_report.js';
import { githubPages, githubPagesUrl, githubRepo } from '../dist/deploy/targets.js';

const TEMPLATE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'templates',
  'notes-supabase',
);

function copyTemplate() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'vibelane-deploy-')));
  cpSync(TEMPLATE, dir, {
    recursive: true,
    filter: (src) => !/[\\/](dist|node_modules)$/.test(src),
  });
  gitInit(dir);
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: dir });
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) };
}

/** Records deploys instead of uploading anything. */
function fakeTarget() {
  const calls = [];
  return {
    calls,
    target: {
      id: 'cloudflare',
      limits: { maxFiles: 20_000, maxFileBytes: 25 * 1024 * 1024 },
      prerequisite: async () => null,
      describe: (req) => `fake: ${req.relDir} -> ${req.name}`,
      deploy: async (req) => {
        calls.push(req);
        return { ok: true, url: `https://preview.${req.name}.pages.dev`, log: 'uploaded' };
      },
    },
  };
}

/** A JWT-shaped string whose payload says role=service_role. Built at run time, never stored. */
function fakeServiceRoleKey() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'supabase', role: 'service_role', iat: 1 })}.${'s'.repeat(43)}`;
}

test('deploy_preview publishes the fixed template only after confirmation', async () => {
  const p = copyTemplate();
  const fake = fakeTarget();
  const s = await connect(p.dir, [
    makeDeployPreviewTool({ cloudflare: fake.target }),
    costReportTool,
  ]);
  try {
    const first = (await s.call('deploy_preview', { target: 'cloudflare', name: 'notes-demo' }))
      .structuredContent;
    assert.equal(first.status, 'needs_confirmation', JSON.stringify(first));
    assert.equal(first.folder, 'dist');
    assert.ok(
      first.gate.some((l) => l === 'check test: ok'),
      first.gate.join('\n'),
    );
    assert.ok(first.gate.includes('security_scan: ok'), first.gate.join('\n'));
    assert.match(first.confirm_token, /^dp_/);
    assert.equal(fake.calls.length, 0, 'nothing is published before the yes');

    const second = (
      await s.call('deploy_preview', {
        target: 'cloudflare',
        name: 'notes-demo',
        confirm_token: first.confirm_token,
      })
    ).structuredContent;
    assert.equal(second.status, 'deployed', JSON.stringify(second));
    assert.equal(second.url, 'https://preview.notes-demo.pages.dev');
    assert.equal(fake.calls.length, 1);
    assert.equal(fake.calls[0].relDir, 'dist');

    const again = (
      await s.call('deploy_preview', {
        target: 'cloudflare',
        name: 'notes-demo',
        confirm_token: first.confirm_token,
      })
    ).structuredContent;
    assert.equal(again.status, 'refused', 'a token works once');
    assert.equal(fake.calls.length, 1);

    const report = (await s.call('cost_report')).structuredContent;
    assert.ok(
      report.recent_deploys.some((d) =>
        d.includes('deployed cloudflare https://preview.notes-demo.pages.dev'),
      ),
      JSON.stringify(report),
    );
  } finally {
    await s.close();
    p.cleanup();
  }
});

test('deploy_preview refuses the leaky template: RLS off and a secret key in the browser code', async () => {
  const p = copyTemplate();
  const fake = fakeTarget();
  // Break it the way generated apps often are: no RLS, admin key in the front-end.
  const migration = join(p.dir, 'supabase', 'migrations', '0001_notes.sql');
  writeFileSync(
    migration,
    readFileSync(migration, 'utf8')
      .split(';')
      .filter((stmt) => !/row level security|create policy/i.test(stmt))
      .join(';'),
  );
  const app = join(p.dir, 'src', 'app.js');
  writeFileSync(app, `const ADMIN_KEY = '${fakeServiceRoleKey()}';\n${readFileSync(app, 'utf8')}`);
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: p.dir });
  const s = await connect(p.dir, [makeDeployPreviewTool({ cloudflare: fake.target })]);
  try {
    const r = (await s.call('deploy_preview', { target: 'cloudflare', name: 'notes-demo' }))
      .structuredContent;
    assert.equal(r.status, 'refused', JSON.stringify(r));
    assert.equal(r.confirm_token, undefined);
    const gate = r.gate.join('\n');
    assert.match(gate, /check test: FAILED/, 'the template tests catch it');
    assert.match(gate, /security_scan: blocked/);
    assert.match(gate, /notes: RLS off/);
    assert.match(gate, /supabase-service-role/);
    assert.match(
      gate,
      /site file dist\/app\.js:1 supabase-service-role/,
      'the built site is scanned too',
    );
    assert.ok(!JSON.stringify(r).includes(fakeServiceRoleKey()), 'the key value is never shown');
    assert.equal(fake.calls.length, 0, 'nothing was published');
  } finally {
    await s.close();
    p.cleanup();
  }
});

test('a confirmation stops working when the site files change', async () => {
  const p = copyTemplate();
  const fake = fakeTarget();
  const s = await connect(p.dir, [makeDeployPreviewTool({ cloudflare: fake.target })]);
  try {
    const first = (await s.call('deploy_preview', { target: 'cloudflare', name: 'notes-demo' }))
      .structuredContent;
    assert.equal(first.status, 'needs_confirmation');
    writeFileSync(join(p.dir, 'dist', 'extra.js'), 'console.log("added after the check")\n');
    const second = (
      await s.call('deploy_preview', {
        target: 'cloudflare',
        name: 'notes-demo',
        confirm_token: first.confirm_token,
      })
    ).structuredContent;
    assert.equal(second.status, 'refused');
    assert.equal(fake.calls.length, 0);
  } finally {
    await s.close();
    p.cleanup();
  }
});

test('deploy_preview will not publish the whole project folder or a folder outside it', async () => {
  const p = copyTemplate();
  const s = await connect(p.dir, [makeDeployPreviewTool({ cloudflare: fakeTarget().target })]);
  try {
    writeFileSync(join(p.dir, 'index.html'), '<!doctype html><title>x</title>');
    const root = await s.call('deploy_preview', { target: 'cloudflare', folder: '.' });
    assert.equal(root.isError, true);
    assert.equal(root.structuredContent.error.code, 'root_folder');
    const outside = await s.call('deploy_preview', { target: 'cloudflare', folder: '../' });
    assert.equal(outside.isError, true);
  } finally {
    await s.close();
    p.cleanup();
  }
});

test('GitHub Pages: pushes the built folder to gh-pages as normal commits, leaving the working tree alone', async () => {
  const p = copyTemplate();
  const remote = realpathSync(mkdtempSync(join(tmpdir(), 'vibelane-remote-')));
  const git = (args, cwd = p.dir) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  try {
    git(['init', '--bare', '--quiet'], remote);
    git(['remote', 'add', 'origin', remote]);
    const statusBefore = git(['status', '--porcelain']);
    const req = {
      root: p.dir,
      dir: join(p.dir, 'dist'),
      relDir: 'dist',
      name: 'notes',
      production: false,
    };
    assert.equal(await githubPages.prerequisite(req), null);
    const r1 = await githubPages.deploy(req);
    assert.equal(r1.ok, true, r1.log);
    const files = git(['ls-tree', '--name-only', 'gh-pages'], remote).split('\n');
    assert.ok(
      files.includes('index.html') && files.includes('config.js') && files.includes('.nojekyll'),
      files.join(','),
    );
    assert.ok(
      !files.includes('src') && !files.includes('package.json'),
      'only the built folder is published',
    );
    writeFileSync(join(p.dir, 'dist', 'about.html'), '<!doctype html><title>About</title>');
    const r2 = await githubPages.deploy(req);
    assert.equal(r2.ok, true, r2.log);
    assert.equal(
      git(['rev-list', '--count', 'gh-pages'], remote),
      '2',
      'second deploy is a child commit (no force push)',
    );
    assert.equal(
      git(['status', '--porcelain']),
      statusBefore,
      'the working tree and index are untouched',
    );
    assert.ok(!existsSync(join(p.dir, 'dist', '.nojekyll')), 'the build folder is not modified');
  } finally {
    p.cleanup();
    rmSync(remote, { recursive: true, force: true, maxRetries: 3 });
  }
});

test('GitHub Pages addresses', () => {
  assert.deepEqual(githubRepo('git@github.com:Ann/notes.git'), { owner: 'Ann', repo: 'notes' });
  assert.deepEqual(githubRepo('https://github.com/Ann/notes'), { owner: 'Ann', repo: 'notes' });
  assert.equal(githubRepo('https://gitlab.com/Ann/notes.git'), null);
  assert.equal(githubPagesUrl('Ann', 'notes'), 'https://ann.github.io/notes/');
  assert.equal(githubPagesUrl('Ann', 'ann.github.io'), 'https://ann.github.io/');
});
