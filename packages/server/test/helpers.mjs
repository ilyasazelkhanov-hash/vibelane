process.env.VIBELANE_LANG = 'en';
process.env.VIBELANE_STATE_DIR ??= join(tmpdir(), `vibelane-state-${process.pid}`);
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '../dist/server.js';

/** A throw-away project folder. files: { 'path/name': 'content' } */
export function tmpProject(files = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'vibelane-test-')));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), content);
  }
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) };
}

export function gitInit(dir) {
  execFileSync('git', ['init', '--quiet'], { cwd: dir });
}

/** Connects a real SDK client to the server in memory. The client checks results against outputSchema. */
export async function connect(root, tools) {
  const server = createServer({ root, tools });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'vibelane-test', version: '0.0.0' });
  await client.connect(clientSide);
  // structuredContent is only validated after the client has seen the tool list.
  await client.listTools();
  return {
    client,
    call: (name, args = {}) => client.callTool({ name, arguments: args }),
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

/** Builds strings that look like credentials without ever storing one in the repo. */
export const fake = {
  github: () => 'ghp' + '_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8',
  aws: () => 'AKIA' + 'Z7Q3XK2M9PLW4RTY',
};
