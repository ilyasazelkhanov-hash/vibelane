import { McpServer } from '@modelcontextprotocol/server';
import { projectRoot } from './paths.js';
import { register, type AnyToolDef } from './tool.js';
import { checkpointTool } from './tools/checkpoint.js';
import { codeMapTool } from './tools/code_map.js';
import { costReportTool } from './tools/cost_report.js';
import { makeDeployPreviewTool } from './tools/deploy_preview.js';
import { planTasksTool } from './tools/plan_tasks.js';
import { reviewPackTool } from './tools/review_pack.js';
import { specCheckTool } from './tools/spec_check.js';
import { makeDocsLookupTool } from './tools/docs_lookup.js';
import { runChecksTool } from './tools/run_checks.js';
import { makeSecurityScanTool } from './tools/security_scan.js';
import { startTool } from './tools/start.js';
import { uiCheckTool } from './tools/ui_check.js';
import { VERSION } from './version.js';

export const INSTRUCTIONS =
  'vibelane takes an app from idea to a checked, secure deploy. Call start first. Loop: spec_check, plan_tasks, ' +
  'then per task code_map, docs_lookup, small change, run_checks, checkpoint. "Done" needs evidence from run_checks. ' +
  "ui_check for pages. security_scan and review_pack before deploy_preview, which needs the person's yes. " +
  'Explain results in plain words.';

export interface ServerOptions {
  root?: string;
  tools?: AnyToolDef[];
}

/** The tools in their fixed order: tools/list is always returned in this order. */
export function defaultTools(): AnyToolDef[] {
  return [
    startTool,
    specCheckTool,
    planTasksTool,
    docsLookupTool(),
    codeMapTool,
    runChecksTool,
    uiCheckTool,
    securityScanTool(),
    reviewPackTool,
    checkpointTool,
    makeDeployPreviewTool(),
    costReportTool,
  ];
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
