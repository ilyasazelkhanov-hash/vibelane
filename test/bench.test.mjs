// The bench itself is tested with a fake agent, so CI needs no model, no network and no key.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { findOpencode } from '../bench/lib/agents.mjs';
import { parseTap } from '../bench/lib/grade.mjs';
import { passAtK, passHatK, summarize } from '../bench/lib/metrics.mjs';
import { isolatedEnv } from '../bench/lib/workspace.mjs';
import { askedHuman, loadTasks, parseArgs, runBench } from '../bench/run.mjs';

test('pass@k and pass^k', () => {
  assert.equal(passAtK(3, 3, 1), 1);
  assert.equal(passAtK(3, 0, 1), 0);
  assert.ok(Math.abs(passAtK(3, 1, 1) - 1 / 3) < 1e-12);
  assert.ok(Math.abs(passAtK(3, 1, 2) - 2 / 3) < 1e-12);
  assert.equal(passHatK(3, 3, 3), 1);
  assert.equal(passHatK(3, 2, 3), 0);
  assert.ok(Math.abs(passHatK(4, 3, 2) - 0.5) < 1e-12);
  assert.equal(passAtK(1, 1, 2), null, 'not enough runs');
});

test('TAP parsing, questions to a person, options', () => {
  const tap =
    'TAP version 13\n# Subtest: a\nok 1 - a\n  ---\n# Subtest: b\nnot ok 2 - security: b\n    ok 1 - nested\n';
  assert.deepEqual(parseTap(tap), [
    { name: 'a', passed: true },
    { name: 'security: b', passed: false },
  ]);
  assert.equal(askedHuman('Should I use SQLite or a JSON file?'), true);
  assert.equal(askedHuman('Done. All tests pass.'), false);
  assert.throws(() => parseArgs(['--agent', 'gpt']), /Unknown agent/);
  assert.throws(() => parseArgs(['--arms', 'kit,other']), /Unknown arm/);
  assert.deepEqual(
    loadTasks().map((t) => t.id),
    ['tip-calculator', 'todo-auth'],
  );
});

test('the agent runs in a private home with no keys from the person', () => {
  process.env.BENCH_TEST_API_KEY = 'x';
  try {
    const env = isolatedEnv('/tmp/h');
    assert.equal(env.BENCH_TEST_API_KEY, undefined);
    assert.equal(env.HOME, '/tmp/h');
    assert.equal(env.USERPROFILE, '/tmp/h');
    assert.equal(env.OPENCODE_DISABLE_CLAUDE_CODE_PROMPT, '1');
  } finally {
    delete process.env.BENCH_TEST_API_KEY;
  }
  assert.equal(findOpencode({ BENCH_OPENCODE: '/x/opencode' }), '/x/opencode');
});

test('end to end with a fake agent: the reference solution passes, a broken one fails', async () => {
  const out = mkdtempSync(join(tmpdir(), 'bench-out-'));
  try {
    const quiet = () => {};
    const good = await runBench(
      {
        ...parseArgs([
          '--agent',
          'fake',
          '--tasks',
          'tip-calculator',
          '--k',
          '1',
          '--out',
          out,
          '--id',
          'good',
        ]),
      },
      quiet,
    );
    assert.deepEqual(
      good.runs.map((r) => [r.arm, r.passed, r.own_tests.passed, r.scan.high]),
      [
        ['kit', true, true, 0],
        ['bare', true, true, 0],
      ],
    );
    assert.equal(good.summary[0].pass_at_1, 1);
    const bad = await runBench(
      {
        ...parseArgs([
          '--agent',
          'fake',
          '--tasks',
          'tip-calculator',
          '--k',
          '1',
          '--arms',
          'bare',
          '--out',
          out,
          '--id',
          'bad',
        ]),
        variant: 'broken',
      },
      quiet,
    );
    const run = bad.runs[0];
    assert.equal(run.passed, false);
    assert.ok(
      run.acceptance.failed.some((n) => /27\.50/.test(n)),
      run.acceptance.failed.join(', '),
    );
    assert.ok(run.acceptance.failed.some((n) => /negative/.test(n)));
    const md = readFileSync(join(out, 'bad.md'), 'utf8');
    assert.match(md, /\| tip-calculator \| bare \| 1 \| 0 % \|/);
    assert.deepEqual(summarize(bad.runs, 3)[0].k, 1);
  } finally {
    rmSync(out, { recursive: true, force: true, maxRetries: 3 });
  }
});
