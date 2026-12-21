#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from './server.js';
import { VERSION } from './version.js';

const arg = process.argv[2];
if (arg === '--version' || arg === '-v') {
  console.log(VERSION);
} else if (arg === '--help' || arg === '-h') {
  console.log(
    [
      `vibelane ${VERSION} — MCP server (stdio).`,
      'Usage: vibelane            start the server (your agent does this for you)',
      '       vibelane --version',
      'Environment: VIBELANE_PROJECT_ROOT (default: current folder), VIBELANE_LANG=ru|en,',
      '             VIBELANE_DOCS_SOURCES, CONTEXT7_API_KEY (optional).',
    ].join('\n'),
  );
} else {
  // stdout is the protocol channel: everything else goes to stderr.
  serveStdio(() => createServer(), { onerror: (e) => console.error(`[vibelane] ${e.message}`) });
}
