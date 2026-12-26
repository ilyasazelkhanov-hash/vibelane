// How to start this copy of vibelane. The package is not on npm and nobody holds the name there, so
// `npx vibelane` would run a stranger's code: the CLI always names the file it is running from.
import { fileURLToPath } from 'node:url';

export const BIN = fileURLToPath(new URL('../bin.js', import.meta.url));

/** For a person or an agent to type in a terminal. */
export const selfCommand = (): string => `node "${BIN}"`;

/** For an app's MCP settings: full paths, because apps start servers with a short PATH. */
export const selfEntry = (extra: string[] = []) => ({
  command: process.execPath,
  args: [BIN, ...extra],
});
