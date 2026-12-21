// Generates per-platform files from one source (packages/server/src/cli/platform.ts).
// Run after `npm run build -w vibelane`. `--check` fails if a generated file is out of date.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  antigravityHooks,
  claudeCodexHooks,
  hookScripts,
} from '../packages/server/dist/cli/platform.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');

const files = {
  'hooks/hooks.json':
    JSON.stringify(
      claudeCodexHooks('${CLAUDE_PLUGIN_ROOT}/hooks/scripts/agent-hook.mjs'),
      null,
      2,
    ) + '\n',
  'hooks.json': JSON.stringify(antigravityHooks('./hooks/scripts/agent-hook.mjs'), null, 2) + '\n',
};
for (const [name, text] of Object.entries(hookScripts())) files[`hooks/scripts/${name}`] = text;

let stale = 0;
for (const [rel, text] of Object.entries(files)) {
  const abs = join(root, rel);
  const current = existsSync(abs) ? readFileSync(abs, 'utf8').replace(/\r\n/g, '\n') : null;
  if (current === text) continue;
  if (check) {
    console.error(`out of date: ${rel}`);
    stale++;
  } else {
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
    console.log(`wrote ${rel}`);
  }
}
if (check && stale) {
  console.error('Run `npm run build` to regenerate platform files.');
  process.exit(1);
}
if (check) console.log(`Generated platform files are up to date (${Object.keys(files).length}).`);
