import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { getEncoding } from 'js-tiktoken';
import { INSTRUCTIONS } from '../dist/server.js';
import { connect, tmpProject } from './helpers.mjs';

const EXPECTED = ['start', 'run_checks', 'security_scan', 'docs_lookup', 'checkpoint'];
const MAX_TOOLS = 12;
const TOKEN_BUDGET = 2000;
const MARGIN = 1.15;

test('tools/list: fixed order, deterministic, every tool has input and output schemas', async () => {
  const p = tmpProject();
  const s = await connect(p.dir);
  try {
    const a = await s.client.listTools();
    const b = await s.client.listTools();
    assert.deepEqual(
      a.tools.map((t) => t.name),
      EXPECTED,
    );
    assert.equal(JSON.stringify(a.tools), JSON.stringify(b.tools));
    assert.ok(a.tools.length <= MAX_TOOLS, `at most ${MAX_TOOLS} tools`);
    for (const t of a.tools) {
      assert.equal(t.inputSchema.type, 'object', `${t.name} inputSchema`);
      assert.equal(t.outputSchema?.type, 'object', `${t.name} outputSchema`);
      assert.ok(t.description && t.description.length <= 300, `${t.name} description is short`);
      assert.equal(typeof t.annotations?.readOnlyHint, 'boolean', `${t.name} annotations`);
    }
  } finally {
    await s.close();
    p.cleanup();
  }
});

test(`startup context fits in ${TOKEN_BUDGET} tokens (o200k_base, +15% margin)`, async () => {
  const p = tmpProject();
  const s = await connect(p.dir);
  try {
    const { tools } = await s.client.listTools();
    const enc = getEncoding('o200k_base');
    const tokens = enc.encode(JSON.stringify(tools) + INSTRUCTIONS).length;
    const withMargin = Math.ceil(tokens * MARGIN);
    console.log(`startup context: ${tokens} tokens, ${withMargin} with margin`);
    assert.ok(withMargin <= TOKEN_BUDGET, `${withMargin} > ${TOKEN_BUDGET}`);
  } finally {
    await s.close();
    p.cleanup();
  }
});

test('unknown argument types are rejected with a clear error', async () => {
  const p = tmpProject();
  const s = await connect(p.dir);
  try {
    const r = await s.call('run_checks', { wait_seconds: 'soon' });
    assert.equal(r.isError, true);
  } finally {
    await s.close();
    p.cleanup();
  }
});

const BIN = fileURLToPath(new URL('../dist/bin.js', import.meta.url));

for (const mode of ['legacy', 'auto']) {
  test(`smoke over stdio with the real SDK client (${mode === 'legacy' ? '2025-11-25 handshake' : '2026-07-28'})`, async () => {
    const p = tmpProject({
      'package.json': JSON.stringify({ name: 'smoke-app', scripts: { lint: 'node -e ""' } }),
    });
    const client = new Client(
      { name: 'smoke', version: '0.0.0' },
      { versionNegotiation: { mode } },
    );
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [BIN],
        env: { ...process.env, VIBELANE_PROJECT_ROOT: p.dir, VIBELANE_LANG: 'en' },
        stderr: 'pipe',
      }),
    );
    try {
      assert.equal(client.getProtocolEra(), mode === 'legacy' ? 'legacy' : 'modern');
      assert.ok(client.getInstructions()?.includes('Call start first'));
      const { tools } = await client.listTools();
      assert.deepEqual(
        tools.map((t) => t.name),
        EXPECTED,
      );
      const r = await client.callTool({ name: 'start', arguments: {} });
      assert.equal(r.isError, undefined);
      assert.equal(r.structuredContent.name, 'smoke-app');
      assert.deepEqual(r.structuredContent.checks_available, ['lint']);
    } finally {
      await client.close();
      p.cleanup();
    }
  });
}
