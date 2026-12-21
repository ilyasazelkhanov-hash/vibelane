// Release smoke test: starts a vibelane MCP server over stdio, checks the handshake and the tool list.
// Usage: node scripts/smoke-stdio.mjs <command> [args...]   e.g. node scripts/smoke-stdio.mjs vibelane
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Usage: node scripts/smoke-stdio.mjs <command> [args...]');
  process.exit(2);
}
const client = new Client({ name: 'vibelane-smoke', version: '0.0.0' });
const started = Date.now();
await client.connect(
  new StdioClientTransport({ command, args, env: { ...process.env }, stderr: 'inherit' }),
);
const info = client.getServerVersion();
const { tools } = await client.listTools();
await client.close();
console.log(`${info?.name} ${info?.version}: ${tools.length} tools in ${Date.now() - started} ms`);
if (info?.name !== 'vibelane' || tools.length < 1 || tools.length > 12) {
  console.error('✗ unexpected server answer');
  process.exit(1);
}
console.log('✓ MCP handshake and tools/list work');
