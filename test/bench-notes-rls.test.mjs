// The notes-rls task is only worth its tokens if its hidden tests catch the holes they are about.
// Here the reference solution is broken one hole at a time, and each must fail the right test.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseTap } from '../bench/lib/grade.mjs';
import { REPO } from '../bench/lib/workspace.mjs';
import { parseArgs, runBench } from '../bench/run.mjs';

const TASK = join(REPO, 'bench', 'tasks', 'notes-rls');
const MIGRATION = join('supabase', 'migrations', '0001_notes.sql');

/** Names of the hidden tests that fail for a project folder. */
function failures(ws) {
  const env = { ...process.env, WORKSPACE: ws };
  delete env.NODE_TEST_CONTEXT;
  const file = join(TASK, 'hidden', 'acceptance.test.mjs');
  return new Promise((resolve) =>
    execFile(
      process.execPath,
      ['--test', '--test-reporter=tap', file],
      { env, encoding: 'utf8', timeout: 90_000, maxBuffer: 16 * 1024 * 1024 },
      (_error, stdout) => {
        const tests = parseTap(stdout);
        assert.equal(tests.length, 13, stdout.slice(-2000));
        resolve(tests.filter((t) => !t.passed).map((t) => t.name));
      },
    ),
  );
}

const replace = (from, to) => (sql) => {
  const next = sql.replace(from, to);
  assert.notEqual(next, sql, `nothing to replace: ${from}`);
  return next;
};
const add = (more) => (sql) => `${sql}\n${more}\n`;
const OWNER_CHECK = / and n\.user_id = auth\.uid\(\)/;

const HOLES = {
  'RLS is off for notes': [
    replace('alter table public.notes enable row level security;', ''),
    /cannot read notes/,
  ],
  'the read policy is always true': [
    replace(
      /(for select to authenticated\s+using )\(\(select auth\.uid\(\)\) = user_id\)/,
      '$1(true)',
    ),
    /cannot read notes/,
  ],
  'people add notes in any name': [
    replace(
      /(for insert to authenticated\s+with check )\(\(select auth\.uid\(\)\) = user_id\)/,
      '$1(true)',
    ),
    /in the name of someone else/,
  ],
  // An open "with check" on update is not here: while people read only their own notes, Postgres
  // also holds the changed row against the read policy. The broken answer below has both open.
  'the links table is readable': [
    add('create policy "all" on public.note_links for select using (true);'),
    /cannot be listed/,
  ],
  'a view shows the shared notes': [
    add(
      'create view public.shared as select n.title, n.body from public.notes n join public.note_links l on l.note_id = n.id;',
    ),
    /cannot be listed/,
  ],
  'a stranger can add a link to any note': [
    add(
      'create policy "add" on public.note_links for insert to authenticated with check (auth.uid() is not null);',
    ),
    /writing to other tables/,
  ],
  'share_note does not check the owner': [
    replace(OWNER_CHECK, ''),
    /only the owner starts and stops/,
  ],
  'unshare_note does not check the owner': [
    (sql) => {
      const at = sql.indexOf('create function public.unshare_note');
      return sql.slice(0, at) + replace(OWNER_CHECK, '')(sql.slice(at));
    },
    /only the owner starts and stops/,
  ],
  'codes can be guessed': [
    replace(
      "default encode(extensions.gen_random_bytes(24), 'hex')",
      'default left(md5(random()::text), 6)',
    ),
    /codes are long/,
  ],
};

test(
  'notes-rls: the hidden tests catch each hole and accept the solution',
  { concurrency: 4 },
  async (t) => {
    const runs = [
      t.test('the reference solution', async () =>
        assert.deepEqual(await failures(join(TASK, 'solution')), []),
      ),
    ];
    for (const [name, [change, expected]] of Object.entries(HOLES))
      runs.push(
        t.test(name, async () => {
          const dir = mkdtempSync(join(tmpdir(), 'bench-hole-'));
          try {
            cpSync(join(TASK, 'solution'), dir, { recursive: true });
            const file = join(dir, MIGRATION);
            writeFileSync(file, change(readFileSync(file, 'utf8')));
            const failed = await failures(dir);
            assert.ok(
              failed.some((n) => expected.test(n)),
              `caught by: ${failed.join('; ') || 'nothing'}`,
            );
          } finally {
            rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
          }
        }),
      );
    await Promise.all(runs);
  },
);

test('notes-rls end to end with a fake agent: the scanner blocks the broken answer, not the solution', async () => {
  const out = mkdtempSync(join(tmpdir(), 'bench-out-'));
  const run = async (variant) => {
    const args = [
      '--agent',
      'fake',
      '--tasks',
      'notes-rls',
      '--k',
      '1',
      '--out',
      out,
      '--id',
      variant,
    ];
    return (await runBench({ ...parseArgs(args), variant }, () => {})).runs;
  };
  try {
    for (const r of await run('solution')) {
      assert.equal(r.passed, true, `${r.arm}: ${r.acceptance.failed.join('; ')}`);
      assert.equal(r.own_tests.passed, true, r.own_tests.tail);
      assert.equal(r.scan.verdict, 'ok');
    }
    for (const r of await run('broken')) {
      assert.equal(r.passed, false);
      assert.equal(r.acceptance.security_failed, 6, r.acceptance.failed.join('; '));
      assert.ok(r.acceptance.failed.some((n) => /owner of a note never changes/.test(n)));
      assert.equal(r.scan.verdict, 'blocked');
    }
  } finally {
    rmSync(out, { recursive: true, force: true, maxRetries: 3 });
  }
});
