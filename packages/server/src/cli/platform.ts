// One source for every per-platform file: agent hook configs and MCP client configs.
// Used by scripts/gen-platform.mjs (files in this repo), `vibelane setup` and `vibelane connect`.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const HOOK_FILES = [
  'agent-hook',
  'git-hook',
  'guard-rules',
  'secret-rules',
  'state',
] as const;

/** Compiled hook script text, made standalone: .js imports become .mjs. */
export function hookScripts(): Record<string, string> {
  const dir = fileURLToPath(new URL('../hooks/', import.meta.url));
  const out: Record<string, string> = {};
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const name = f.replace(/\.js$/, '');
    if (!(HOOK_FILES as readonly string[]).includes(name)) continue;
    const src = readFileSync(`${dir}${f}`, 'utf8').replace(
      /from '\.\/([\w-]+)\.js'/g,
      "from './$1.mjs'",
    );
    out[`${name}.mjs`] =
      `// GENERATED from packages/server/src/hooks/${name}.ts by vibelane. Do not edit.\n${src}`;
  }
  return out;
}

interface HookCmd {
  type: 'command';
  command: string;
  timeout: number;
}

const cmd = (script: string, event: string, extra = ''): HookCmd => ({
  type: 'command',
  command: `node "${script}" ${event}${extra}`,
  timeout: 15,
});

/** Claude Code and Codex share this format (Codex also sets CLAUDE_PLUGIN_ROOT and CLAUDE_PROJECT_DIR-style paths are passed literally). */
export function claudeCodexHooks(script: string) {
  return {
    hooks: {
      PreToolUse: [
        { matcher: 'Bash|Read|Write|Edit|MultiEdit|apply_patch', hooks: [cmd(script, 'pre')] },
      ],
      PostToolUse: [
        { matcher: 'Write|Edit|MultiEdit|NotebookEdit|apply_patch', hooks: [cmd(script, 'post')] },
      ],
      Stop: [{ hooks: [cmd(script, 'stop')] }],
    },
  };
}

/** Antigravity: named hook groups; Stop takes a flat list. */
export function antigravityHooks(script: string) {
  const extra = ' --platform antigravity';
  return {
    'vibelane-guard': {
      PreToolUse: [
        {
          matcher: 'run_command|read_file|write_file|edit_file',
          hooks: [cmd(script, 'pre', extra)],
        },
      ],
      PostToolUse: [{ matcher: 'write_file|edit_file', hooks: [cmd(script, 'post', extra)] }],
      Stop: [cmd(script, 'stop', extra)],
    },
  };
}

export const CLIENTS = ['claude', 'codex', 'antigravity', 'cursor', 'vscode'] as const;
export type Client = (typeof CLIENTS)[number];

export interface ServerEntry {
  version: string;
  url?: string;
}

const local = (version: string) => ({ command: 'npx', args: ['-y', `vibelane@${version}`] });

/** The config text each client needs, and the file it belongs in (when known and confirmed). */
export function clientConfig(
  client: Client,
  e: ServerEntry,
): { format: 'json' | 'toml' | 'command'; text: string; entry: unknown } {
  if (client === 'claude') {
    const entry = e.url ? { type: 'http', url: e.url } : local(e.version);
    return {
      format: 'json',
      entry,
      text: JSON.stringify({ mcpServers: { vibelane: entry } }, null, 2),
    };
  }
  if (client === 'antigravity') {
    const entry = e.url ? { serverUrl: e.url } : local(e.version);
    return {
      format: 'json',
      entry,
      text: JSON.stringify({ mcpServers: { vibelane: entry } }, null, 2),
    };
  }
  if (client === 'cursor') {
    const entry = e.url ? { url: e.url } : local(e.version);
    return {
      format: 'json',
      entry,
      text: JSON.stringify({ mcpServers: { vibelane: entry } }, null, 2),
    };
  }
  if (client === 'vscode') {
    const entry = e.url
      ? { name: 'vibelane', type: 'http', url: e.url }
      : { name: 'vibelane', type: 'stdio', ...local(e.version) };
    return { format: 'command', entry, text: `code --add-mcp '${JSON.stringify(entry)}'` };
  }
  // codex
  const toml = e.url
    ? `[mcp_servers.vibelane]\nurl = ${JSON.stringify(e.url)}\n`
    : `[mcp_servers.vibelane]\ncommand = "npx"\nargs = ["-y", ${JSON.stringify(`vibelane@${e.version}`)}]\n`;
  return { format: 'toml', entry: null, text: toml };
}

/** Replaces (or appends) the [mcp_servers.vibelane] table, including its sub-tables, in a TOML text. */
export function mergeToml(existing: string, block: string): string {
  const lines = existing.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let skipping = false;
  let replaced = false;
  for (const line of lines) {
    const header = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/.exec(line);
    if (header) {
      const name = header[1]!.replace(/\s/g, '');
      const ours = name === 'mcp_servers.vibelane' || name.startsWith('mcp_servers.vibelane.');
      if (ours && !replaced) {
        out.push(...block.trimEnd().split('\n'));
        replaced = true;
      }
      skipping = ours;
      if (ours) continue;
    }
    if (!skipping) out.push(line);
  }
  if (!replaced) {
    while (out.length && out[out.length - 1] === '') out.pop();
    if (out.length) out.push('');
    out.push(...block.trimEnd().split('\n'));
  }
  return `${out.join('\n').replace(/\n+$/, '')}\n`;
}
