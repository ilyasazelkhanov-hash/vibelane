import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { connect, gitInit, tmpProject } from './helpers.mjs';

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

export const GOOD_SPEC = `# Todo app

## Goal
Let one person keep a short list of things to do in the browser.

## Users
A person who plans their day on a phone.

## Acceptance criteria
- Typing a task and pressing Enter shows it at the top of the list.
- Clicking the checkbox crosses the task out.
- After a page reload the list still contains the same tasks.

## Definition of done
- \`npm test\` and \`npm run build\` pass.
- The person saw the three criteria working in the browser.
`;

test('spec_check: no SPEC.md gives the four basic questions', () =>
  withProject({}, async (s) => {
    const o = (await s.call('spec_check')).structuredContent;
    assert.equal(o.status, 'missing');
    assert.equal(o.questions.length, 4);
    assert.deepEqual(o.missing, ['Goal', 'Users', 'Acceptance criteria', 'Definition of done']);
  }));

test('spec_check: a complete spec is ready and counts criteria', () =>
  withProject({ 'SPEC.md': GOOD_SPEC }, async (s) => {
    const o = (await s.call('spec_check')).structuredContent;
    assert.equal(o.status, 'ready', JSON.stringify(o));
    assert.equal(o.criteria, 3);
    assert.match(o.next_step, /plan_tasks/);
  }));

test('spec_check: finds gaps, placeholders, vague criteria and contradictions (Russian headings too)', () =>
  withProject(
    {
      'SPEC.md': `# Магазин
## Цель
TODO
## Критерии приёмки
- Сайт быстрый и удобный
- Корзина показывает сумму заказа
## В рамках
- Оплата картой
## Вне рамок
- Оплата картой
`,
    },
    async (s) => {
      const o = (await s.call('spec_check')).structuredContent;
      assert.equal(o.status, 'needs_work');
      assert.deepEqual(o.missing, ['Users', 'Definition of done']);
      const issues = o.issues.join('\n');
      assert.match(issues, /Placeholder/);
      assert.match(issues, /Vague criterion: "Сайт быстрый/);
      assert.doesNotMatch(issues, /Корзина/, 'a criterion with a visible result is not vague');
      assert.match(issues, /Contradiction: "Оплата картой"/);
    },
  ));

test('plan_tasks: write, read, refuse completion without evidence, complete with evidence', () =>
  withProject({ 'SPEC.md': GOOD_SPEC }, async (s, dir) => {
    const w = await s.call('plan_tasks', {
      action: 'write',
      tasks: [
        {
          title: 'Add a task list page',
          check: 'npm test: list renders',
          minutes: 30,
          covers: [1],
        },
        { title: 'Cross out done tasks', check: 'npm test: toggle', minutes: 120, covers: [2] },
      ],
    });
    assert.equal(w.isError, undefined, JSON.stringify(w.content));
    const warnings = w.structuredContent.warnings.join(' ');
    assert.match(warnings, /T2: 120 min/);
    assert.match(warnings, /no task: AC3/);
    const md = readFileSync(join(dir, 'TASKS.md'), 'utf8');
    assert.match(
      md,
      /- \[ \] \*\*T1\*\* Add a task list page\n {2}- Check: npm test: list renders/,
    );

    const r = (await s.call('plan_tasks', { action: 'read' })).structuredContent;
    assert.match(r.next_step, /T1/);

    const bad = await s.call('plan_tasks', { action: 'complete', id: 'T1' });
    assert.equal(bad.isError, true);
    assert.equal(bad.structuredContent.error.code, 'evidence_required');

    const ok = await s.call('plan_tasks', {
      action: 'complete',
      id: 'T1',
      evidence: 'run_checks: test passed, 4/4',
    });
    assert.equal(ok.structuredContent.tasks[0].done, true);
    assert.match(
      readFileSync(join(dir, 'TASKS.md'), 'utf8'),
      /- \[x\] \*\*T1\*\*[^\n]*\n[^\n]*\n[^\n]*\n {2}- Done: run_checks: test passed/,
    );

    const again = await s.call('plan_tasks', {
      action: 'write',
      tasks: [{ title: 'New plan', check: 'npm test' }],
    });
    assert.equal(
      again.structuredContent.error.code,
      'tasks_in_progress',
      'done work is not overwritten silently',
    );
  }));

test('code_map: map and search, inside the project only', () =>
  withProject(
    {
      'package.json': '{"name":"x"}',
      'src/cart/total.ts': 'export function cartTotal(items) {\n  return items.length;\n}\n',
      'src/index.ts': "import { cartTotal } from './cart/total';\n",
      'node_modules/dep/index.js': 'cartTotal',
    },
    async (s) => {
      const m = (await s.call('code_map')).structuredContent;
      assert.equal(m.mode, 'map');
      assert.equal(m.files, 3, 'node_modules is skipped');
      assert.ok(m.key_files.includes('package.json') && m.key_files.includes('src/index.ts'));
      const q = (await s.call('code_map', { query: 'cartTotal' })).structuredContent;
      assert.deepEqual(q.matches.map((x) => x.file).sort(), ['src/cart/total.ts', 'src/index.ts']);
      assert.ok(q.matches.every((x) => x.line >= 1));
      const out = await s.call('code_map', { path: '..' });
      assert.equal(out.isError, true);
    },
  ));

test('review_pack: diff, new files and criteria; secrets masked; bad refs rejected', () =>
  withProject({ 'SPEC.md': GOOD_SPEC, 'a.txt': 'one\n' }, async (s, dir) => {
    const notGit = await s.call('review_pack');
    assert.equal(notGit.structuredContent.error.code, 'not_a_git_repo');
    gitInit(dir);
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: 't',
      GIT_AUTHOR_EMAIL: 't@t',
      GIT_COMMITTER_NAME: 't',
      GIT_COMMITTER_EMAIL: 't@t',
    };
    execFileSync('git', ['add', '-A'], { cwd: dir });
    execFileSync('git', ['commit', '-qm', 'init'], { cwd: dir, env });
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\n');
    writeFileSync(join(dir, 'b.ts'), 'const key = "sk-ant-' + 'api03-' + 'x'.repeat(40) + '";\n');
    const o = (await s.call('review_pack')).structuredContent;
    assert.deepEqual(o.files, ['a.txt +1 -0', 'b.ts +2 -0 (new)']);
    assert.match(o.diff, /\+two/);
    assert.doesNotMatch(o.diff, /x{40}/, 'secrets are masked in the pack');
    assert.equal(o.criteria.length, 3);
    assert.match(o.brief, /Skip style/);
    const bad = await s.call('review_pack', { base: '--output=/tmp/x' });
    assert.equal(bad.structuredContent.error.code, 'bad_ref');
  }));
