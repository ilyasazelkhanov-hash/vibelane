import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPrivateAddress, safeFetch } from '../dist/net.js';
import { configuredSources, focus, makeDocsLookupTool } from '../dist/tools/docs_lookup.js';
import { osvPython } from '../dist/tools/security_scan.js';
import { tmpProject } from './helpers.mjs';

const ok = (text, url, contentType = 'text/plain') => ({
  status: 200,
  url,
  contentType,
  text,
  truncated: false,
});
const notFound = (url) => ({
  status: 404,
  url,
  contentType: 'text/html',
  text: '<html>',
  truncated: false,
});

function fakeFetcher(routes) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, opts });
    for (const [prefix, respond] of Object.entries(routes))
      if (url.startsWith(prefix)) return respond(url);
    return notFound(url);
  };
  fn.calls = calls;
  return fn;
}

const noRemote = async () => {
  throw new Error('offline');
};

test('docs_lookup: npm package → homepage → llms.txt', async () => {
  const fetcher = fakeFetcher({
    'https://registry.npmjs.org/': () =>
      ok(
        JSON.stringify({
          homepage: 'https://lib.example/',
          repository: { url: 'git+https://github.com/acme/lib.git' },
        }),
        'x',
      ),
    'https://lib.example/llms.txt': (u) =>
      ok('# Lib\n\n- [Routing](https://lib.example/routing)\n', u),
  });
  const tool = makeDocsLookupTool({ fetcher, connect: noRemote, env: {} });
  const o = await tool.run({ library: 'lib' });
  assert.equal(o.found, true);
  assert.equal(o.source, 'llms_txt');
  assert.deepEqual(o.resolved, { npm: 'lib', site: 'https://lib.example/', repo: 'acme/lib' });
  assert.match(o.content, /Routing/);
});

test('docs_lookup falls through sources, reads remote argument names, skips Context7 without a key', async () => {
  const fetcher = fakeFetcher({});
  const seen = [];
  const connect = async (url) => ({
    listTools: async () =>
      url.includes('deepwiki')
        ? [{ name: 'ask_wiki_question', properties: ['repoName', 'question'] }]
        : [],
    callTool: async (name, args) => {
      seen.push({ url, name, args });
      return 'Answer about middleware';
    },
    close: async () => {},
  });
  const tool = makeDocsLookupTool({ fetcher, connect, env: {} });
  const o = await tool.run({ library: 'acme/lib', topic: 'middleware' });
  assert.equal(o.source, 'deepwiki');
  assert.deepEqual(seen, [
    {
      url: 'https://mcp.deepwiki.com/mcp',
      name: 'ask_wiki_question',
      args: { repoName: 'acme/lib', question: 'middleware' },
    },
  ]);

  const none = await makeDocsLookupTool({ fetcher, connect: noRemote, env: {} }).run({
    library: 'acme/lib',
  });
  assert.equal(none.found, false);
  assert.deepEqual(
    none.tried.map((t) => [t.source, t.result]),
    [
      ['llms_txt', 'not_found'],
      ['deepwiki', 'error'],
      ['gitmcp', 'error'],
      ['github_readme', 'not_found'],
      ['context7', 'skipped'],
    ],
  );
  assert.match(none.next_step, /owner\/repo/);
});

test('docs_lookup uses Context7 only with a key, sent as a header', async () => {
  const fetcher = fakeFetcher({
    'https://context7.com/api/v2/libs/search': () =>
      ok('{"results":[{"id":"/acme/lib"}]}', 'x', 'application/json'),
    'https://context7.com/api/v2/context': (u) => ok('Context7 docs', u),
  });
  const tool = makeDocsLookupTool({
    fetcher,
    connect: noRemote,
    env: { CONTEXT7_API_KEY: 'test-key', VIBELANE_DOCS_SOURCES: 'context7' },
  });
  const o = await tool.run({ library: 'acme/lib' });
  assert.equal(o.source, 'context7');
  assert.ok(fetcher.calls.every((c) => c.opts.headers.authorization === 'Bearer test-key'));
  assert.ok(
    fetcher.calls.every((c) => !c.url.includes('test-key')),
    'the key is never put in a URL',
  );
});

test('docs_lookup rejects odd library names', async () => {
  const tool = makeDocsLookupTool({ fetcher: fakeFetcher({}), connect: noRemote, env: {} });
  await assert.rejects(tool.run({ library: 'lib; rm -rf /' }), /documentation/);
});

test('docs sources are configurable', () => {
  assert.deepEqual(configuredSources({ VIBELANE_DOCS_SOURCES: 'github_readme, bogus,llms_txt' }), [
    'github_readme',
    'llms_txt',
  ]);
});

test('focus keeps the lines about the topic', () => {
  const text = Array.from({ length: 400 }, (_, i) =>
    i === 300 ? 'Middleware runs before handlers' : `line ${i} filler text`,
  ).join('\n');
  const f = focus(text, 'middleware', 500);
  assert.ok(f.truncated);
  assert.match(f.text, /Middleware runs/);
});

test('private and loopback addresses are blocked (SSRF)', async () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '192.168.0.1',
    '172.16.5.5',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    'fd00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
  ])
    assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700::1111'])
    assert.equal(isPrivateAddress(ip), false, ip);
  for (const url of [
    'http://example.com',
    'https://127.0.0.1/',
    'https://[::1]/',
    'file:///etc/passwd',
    'https://user:pw@example.com/',
    'https://localhost/',
  ])
    await assert.rejects(safeFetch(url), /public https/, url);
});

test('OSV check for pinned Python packages', async () => {
  const p = tmpProject({ 'requirements.txt': 'jinja2==2.4.1\nrequests>=2\n' });
  try {
    let body;
    const fetcher = async (url, opts) => {
      body = JSON.parse(opts.body);
      return ok(
        JSON.stringify({ results: [{ vulns: [{ id: 'GHSA-xxxx' }] }] }),
        url,
        'application/json',
      );
    };
    const d = await osvPython(p.dir, fetcher);
    assert.deepEqual(body, {
      queries: [{ package: { name: 'jinja2', ecosystem: 'PyPI' }, version: '2.4.1' }],
    });
    assert.equal(d.status, 'issues');
    assert.equal(d.items[0], 'jinja2==2.4.1 (unknown): GHSA-xxxx');
  } finally {
    p.cleanup();
  }
});
