// Walks the whole vibelane workflow on the reference SPEC.md, through the real MCP tools,
// the way an agent following the skills would. Done criterion of stage 2.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { connect, gitInit, tmpProject } from './helpers.mjs';

// This file runs under node --test; the project's own node --test must not report into it.
delete process.env.NODE_TEST_CONTEXT;

const SPEC = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    '..',
    'examples',
    'reference-spec',
    'SPEC.md',
  ),
  'utf8',
);

const CODE = `export function perPerson(bill, tipPercent, people) {
  if (!(people >= 1)) throw new Error('At least one person');
  const total = bill * (1 + tipPercent / 100);
  return Math.ceil(Math.round(total * 100 * 1000) / 1000 / people) / 100;
}
`;
const TESTS = `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { perPerson } from './tip.mjs';
test('AC1 100, 10 %, 4 people', () => assert.equal(perPerson(100, 10, 4), 27.5));
test('AC2 zero people', () => assert.throws(() => perPerson(100, 10, 0), /At least one person/));
test('AC3 rounds up', () => assert.equal(perPerson(10, 15, 3), 3.84));
`;

test('reference SPEC.md: spec → plan → build → green checks → evidence → review pack', async () => {
  const p = tmpProject({
    'SPEC.md': SPEC,
    'package.json': JSON.stringify({
      name: 'tips',
      type: 'module',
      scripts: { test: 'node --test' },
    }),
  });
  const s = await connect(p.dir);
  try {
    const start = (await s.call('start')).structuredContent;
    assert.deepEqual(start.checks_available, ['test']);

    const spec = (await s.call('spec_check')).structuredContent;
    assert.equal(spec.status, 'ready', JSON.stringify(spec));
    assert.equal(spec.criteria, 3);

    gitInit(p.dir);
    assert.equal(
      (await s.call('checkpoint', { action: 'save', label: 'spec agreed' })).isError,
      undefined,
    );

    const plan = await s.call('plan_tasks', {
      action: 'write',
      tasks: [
        {
          title: 'Per-person amount with tip',
          check: 'npm test: AC1, AC3',
          minutes: 20,
          covers: [1, 3],
        },
        { title: 'Reject zero people', check: 'npm test: AC2', minutes: 15, covers: [2] },
      ],
    });
    assert.deepEqual(plan.structuredContent.warnings, []);

    // A red run first: code without the guard for zero people.
    writeFileSync(
      join(p.dir, 'tip.mjs'),
      CODE.replace("  if (!(people >= 1)) throw new Error('At least one person');\n", ''),
    );
    writeFileSync(join(p.dir, 'tip.test.mjs'), TESTS);
    const red = (await s.call('run_checks', { wait_seconds: 100 })).structuredContent;
    assert.equal(red.status, 'failed');
    const early = await s.call('plan_tasks', { action: 'complete', id: 'T2', evidence: 'x' });
    assert.equal(early.structuredContent.error.code, 'evidence_required');

    // Fix, then green.
    writeFileSync(join(p.dir, 'tip.mjs'), CODE);
    const green = (await s.call('run_checks', { wait_seconds: 100 })).structuredContent;
    assert.equal(green.status, 'passed', JSON.stringify(green));
    const evidence = `run_checks: ${green.results.map((r) => `${r.name} ${r.passed ? 'passed' : 'failed'}`).join(', ')}`;
    for (const id of ['T1', 'T2']) {
      assert.equal(
        (await s.call('plan_tasks', { action: 'complete', id, evidence })).isError,
        undefined,
      );
    }
    const tasks = (await s.call('plan_tasks', { action: 'read' })).structuredContent;
    assert.ok(tasks.tasks.every((t) => t.done));
    assert.match(readFileSync(join(p.dir, 'TASKS.md'), 'utf8'), /Done: run_checks: test passed/);

    const pack = (await s.call('review_pack')).structuredContent;
    assert.ok(pack.files.some((f) => f.startsWith('tip.mjs')));
    assert.equal(pack.criteria.length, 3);

    const scan = (await s.call('security_scan', { dependencies: false })).structuredContent;
    assert.notEqual(scan.verdict, 'blocked');
  } finally {
    await s.close();
    p.cleanup();
  }
});
