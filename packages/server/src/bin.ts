#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { runCli } from './cli/main.js';
import { m, setLang } from './cli/messages.js';
import { createServer } from './server.js';
import { VERSION } from './version.js';

const argv = process.argv.slice(2);
const arg = argv[0];
if (arg === '--version' || arg === '-v') {
  console.log(VERSION);
} else if (arg === '--help' || arg === '-h' || arg === 'help') {
  const i = argv.indexOf('--lang');
  setLang(i >= 0 ? argv[i + 1] : undefined);
  console.log(m('help', { version: VERSION }));
} else if (arg && !arg.startsWith('-')) {
  // A command (setup, doctor, connect, scan, uninstall); unknown words get a helpful message.
  runCli(argv).then(
    (code) => process.exit(code),
    (e: unknown) => {
      console.error(e instanceof Error ? e.message : String(e));
      process.exit(1);
    },
  );
} else {
  // No command: run the MCP server. stdout is the protocol channel: everything else goes to stderr.
  serveStdio(() => createServer(), { onerror: (e) => console.error(`[vibelane] ${e.message}`) });
}
