// The bench itself is tested with a fake agent, so CI needs no model, no network and no key.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  AGENTS,
  findOpencode,
  kitCalls,
  opencodeUsage,
  providerLimit,
  trackDescendants,
} from '../bench/lib/agents.mjs';
import { parseTap } from '../bench/lib/grade.mjs';
import { passAtK, passHatK, summarize } from '../bench/lib/metrics.mjs';
import { isolatedEnv, mentionsRepo, REPO } from '../bench/lib/workspace.mjs';
import { askedHuman, classifyOld, loadTasks, parseArgs, runBench } from '../bench/run.mjs';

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
    ['notes-rls', 'tip-calculator', 'todo-auth'],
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

test('nothing in the agent environment points at the bench repository', () => {
  const sep = process.platform === 'win32' ? ';' : ':';
  const env = isolatedEnv('/tmp/h', '/tmp/h/work/t', {
    PWD: REPO,
    INIT_CWD: REPO,
    npm_package_json: join(REPO, 'package.json'),
    SOME_DIR: join(REPO, 'bench'),
    PATH: [join(REPO, 'node_modules', '.bin'), '/usr/bin'].join(sep),
    LANG: 'en_US.UTF-8',
  });
  assert.equal(env.PWD, '/tmp/h/work/t', 'opencode reads its project folder from PWD');
  assert.equal(env.INIT_CWD, undefined);
  assert.equal(env.npm_package_json, undefined);
  assert.equal(env.SOME_DIR, undefined);
  assert.equal(env.PATH, '/usr/bin');
  assert.equal(env.LANG, 'en_US.UTF-8');
  assert.equal(
    Object.values(env).some((v) => mentionsRepo(v)),
    false,
  );
  // JSON doubles backslashes; case and slash style must not matter.
  assert.ok(mentionsRepo(JSON.stringify({ path: REPO.toUpperCase() })));
  assert.ok(mentionsRepo(REPO.replace(/\\/g, '/')));
});

test('a run that touched the repository is left out of the numbers', () => {
  const run = (passed, contaminated) => ({
    task: 't',
    arm: 'kit',
    passed,
    contaminated,
    acceptance: { total: 1, passed: passed ? 1 : 0, security_failed: 0 },
    own_tests: { passed: true },
    scan: { high: 0 },
    usage: { tokens_total: 1, cost_usd: 0, kit_tool_calls: 0 },
    minutes: 1,
    interventions: 0,
  });
  const [s] = summarize([run(true, true), run(false, false)], 3);
  assert.equal(s.left_out, 1);
  assert.equal(s.runs, 1);
  assert.equal(s.pass_at_1, 0);
  const [none] = summarize([run(true, true)], 3);
  assert.equal(none.pass_at_1, null);
  assert.equal(none.pass_hat_k, null);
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

test("vibelane calls are counted, also through opencode's execute tool", () => {
  const code =
    'const a = await tools.vibelane.start();\nreturn tools.vibelane.spec_check({}) && tools.other.x();';
  assert.deepEqual(kitCalls({ name: 'execute', state: { input: { code } } }), [
    'start',
    'spec_check',
  ]);
  assert.deepEqual(kitCalls({ name: 'vibelane_run_checks' }), ['run_checks']);
  assert.deepEqual(kitCalls({ name: 'shell', state: { input: { command: 'ls' } } }), []);
});

test('usage is read from an opencode session database', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const home = mkdtempSync(join(tmpdir(), 'bench-db-'));
  try {
    const dir = join(home, 'data', 'opencode');
    mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(join(dir, 'opencode.db'));
    db.exec('create table session_message (seq integer, type text, data text)');
    const add = db.prepare('insert into session_message values (?, ?, ?)');
    const tool = (name, input) => ({ type: 'tool', name, state: { status: 'completed', input } });
    add.run(1, 'user', JSON.stringify({ content: [{ type: 'text', text: 'hi' }] }));
    add.run(
      2,
      'assistant',
      JSON.stringify({
        cost: 0.01,
        tokens: { input: 100, output: 20, reasoning: 5, cache: { read: 50 } },
        content: [
          tool('execute', { code: 'await tools.vibelane.start()' }),
          tool('read', { path: join(REPO, 'bench', 'tasks') }),
        ],
      }),
    );
    add.run(
      3,
      'assistant',
      JSON.stringify({
        cost: 0,
        tokens: { input: 10, output: 2 },
        content: [{ type: 'text', text: 'Done.' }],
      }),
    );
    db.close();
    const u = await opencodeUsage(home);
    assert.equal(u.tokens_total, 137);
    assert.equal(u.tokens_cache_read, 50);
    assert.equal(u.steps, 2);
    assert.equal(u.tool_calls, 2);
    assert.deepEqual(u.kit_tools, { start: 1 });
    assert.equal(u.repo_access, 1, 'reading the bench repository is noticed');
    assert.equal(u.last_text, 'Done.');
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 3 });
  }
});

test('a provider limit is recognised in the event stream', () => {
  const line = JSON.stringify({
    type: 'error',
    error: {
      type: 'provider.free-limit',
      message: 'Free usage limit reached.',
      status: 429,
      retryAfterMs: 3751000,
    },
  });
  assert.deepEqual(providerLimit(`{"type":"step"}\n${line}\n`), {
    type: 'provider.free-limit',
    message: 'Free usage limit reached.',
    retry_after_ms: 3751000,
  });
  assert.equal(
    providerLimit('{"type":"error","error":{"type":"tool","message":"file not found"}}'),
    null,
  );
  assert.equal(providerLimit('not json'), null);
});

test('a run the provider refused is left out, waited for and run again; --resume redoes only missing runs', async () => {
  const out = mkdtempSync(join(tmpdir(), 'bench-out-'));
  let calls = 0;
  AGENTS.flaky = async (ctx) => {
    calls++;
    const r = await AGENTS.fake(ctx);
    return calls === 1
      ? {
          ...r,
          exit_code: 1,
          provider_limit: { type: 'provider.free-limit', message: 'limit', retry_after_ms: 60_000 },
        }
      : r;
  };
  const waits = [];
  try {
    const o = {
      ...parseArgs([
        '--agent',
        'fake',
        '--tasks',
        'tip-calculator',
        '--arms',
        'bare',
        '--k',
        '1',
        '--out',
        out,
        '--id',
        'lim',
      ]),
      agent: 'flaky',
    };
    const res = await runBench(o, () => {}, { wait: async (ms) => waits.push(ms) });
    assert.deepEqual(
      res.runs.map((r) => r.left_out),
      ['provider-limit', null],
    );
    assert.deepEqual(waits, [75_000], 'retry_after plus 15 s');
    assert.equal(res.summary[0].runs, 1);
    assert.equal(res.summary[0].left_out, 1);
    assert.equal(res.summary[0].pass_at_1, 1);

    // An old file: one good run and one that never started; --resume reruns only the second.
    const old = JSON.parse(readFileSync(join(out, 'lim.json'), 'utf8'));
    old.meta.k = 2;
    old.meta.agent = 'fake';
    const good = old.runs[1];
    const dead = {
      ...good,
      round: 2,
      passed: false,
      exit_code: 1,
      left_out: undefined,
      usage: { ...good.usage, tokens_total: 0 },
    };
    delete dead.left_out;
    old.runs = [good, dead];
    assert.equal(classifyOld(dead).left_out, 'not-started');
    assert.equal(classifyOld(good).left_out, null);
    const file = join(out, 'old.json');
    writeFileSync(file, JSON.stringify(old));
    const resumed = await runBench({ ...parseArgs(['--out', out]), resume: file }, () => {});
    assert.deepEqual(
      resumed.runs.map((r) => [r.round, r.left_out ?? null, r.passed]),
      [
        [1, null, true],
        [2, 'not-started', false],
        [2, null, true],
      ],
    );
    assert.equal(resumed.meta.sessions.length, 2, 'the first session and the resume');
    assert.equal(resumed.summary[0].runs, 2);
  } finally {
    delete AGENTS.flaky;
    rmSync(out, { recursive: true, force: true, maxRetries: 3 });
  }
});

test('processes the agent started are followed, even after their parent exits', () => {
  const root = { pid: 10, ppid: 1, t: 100 };
  const known = new Map();
  // The agent's shell (20) starts npm (30), which starts a server (40).
  trackDescendants(
    [root, { pid: 20, ppid: 10, t: 110 }, { pid: 30, ppid: 20, t: 120 }],
    root,
    known,
  );
  // Later the shell is gone; the server appears under npm; pid 20 now belongs to an old process.
  trackDescendants(
    [
      root,
      { pid: 30, ppid: 20, t: 120 },
      { pid: 40, ppid: 30, t: 130 },
      { pid: 50, ppid: 7, t: 50 },
    ],
    root,
    known,
  );
  assert.deepEqual([...known.keys()].sort(), [20, 30, 40]);
  // A process that took a known pid but is older than its supposed parent is never taken.
  const k2 = trackDescendants([root, { pid: 60, ppid: 10, t: 90 }], root, new Map());
  assert.equal(k2.size, 0);
});
