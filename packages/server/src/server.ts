import { McpServer } from '@modelcontextprotocol/server';
import { projectRoot } from './paths.js';
import { register, type AnyToolDef } from './tool.js';
import { checkpointTool } from './tools/checkpoint.js';
import { makeDocsLookupTool } from './tools/docs_lookup.js';
import { runChecksTool } from './tools/run_checks.js';
import { makeSecurityScanTool } from './tools/security_scan.js';
import { startTool } from './tools/start.js';
import { VERSION } from './version.js';

export const INSTRUCTIONS =
  'vibelane helps take an app from idea to a checked, secure deploy. Call start first. ' +
  'Save a checkpoint before risky changes, use docs_lookup before coding with a library, ' +
  'run run_checks after changes and security_scan before publishing. Explain results to the person in plain words.';

export interface ServerOptions {
  root?: string;
  tools?: AnyToolDef[];
}

/** The tools in their fixed order: tools/list is always returned in this order. */
export function defaultTools(): AnyToolDef[] {
  return [startTool, runChecksTool, securityScanTool(), docsLookupTool(), checkpointTool];
}

const securityScanTool = () => makeSecurityScanTool();
const docsLookupTool = () => makeDocsLookupTool();

export function createServer(opts: ServerOptions = {}): McpServer {
  const server = new McpServer(
    { name: 'vibelane', version: VERSION },
    {
      instructions: INSTRUCTIONS,
      cacheHints: { 'tools/list': { ttlMs: 3_600_000, cacheScope: 'private' } },
    },
  );
  const root = opts.root ?? projectRoot();
  for (const tool of opts.tools ?? defaultTools()) register(server, tool, () => ({ root }));
  return server;
}
