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
  /** Claude Code 2.1.295+ and Codex: refuse the action when the hook crashes or times out. */
  onFailure?: 'block';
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
        {
          matcher: 'Bash|Read|Write|Edit|MultiEdit|apply_patch',
          hooks: [{ ...cmd(script, 'pre'), onFailure: 'block' as const }],
        },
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
  /** Extra arguments for the local server, e.g. --profiles=compat. */
  extraArgs?: string[];
}

const local = (version: string, extra: string[] = []) => ({
  command: 'npx',
  args: ['-y', `vibelane@${version}`, ...extra],
});

export type ServerSpec = { url: string } | { command: string; args: string[] };

/** The config text one client needs for one named server (vibelane or a provider's own server). */
export function serverConfig(
  client: Client,
  name: string,
  spec: ServerSpec,
): { format: 'json' | 'toml' | 'command'; text: string; entry: unknown } {
  const url = 'url' in spec ? spec.url : undefined;
  const cmd = 'url' in spec ? undefined : { command: spec.command, args: spec.args };
  if (client === 'codex') {
    const toml = url
      ? `[mcp_servers.${name}]\nurl = ${JSON.stringify(url)}\n`
      : `[mcp_servers.${name}]\ncommand = ${JSON.stringify(cmd!.command)}\nargs = [${cmd!.args.map((a) => JSON.stringify(a)).join(', ')}]\n`;
    return { format: 'toml', entry: null, text: toml };
  }
  if (client === 'vscode') {
    const entry = url ? { name, type: 'http', url } : { name, type: 'stdio', ...cmd };
    return { format: 'command', entry, text: `code --add-mcp '${JSON.stringify(entry)}'` };
  }
  const entry = url
    ? client === 'claude'
      ? { type: 'http', url }
      : client === 'antigravity'
        ? { serverUrl: url }
        : { url }
    : cmd;
  return {
    format: 'json',
    entry,
    text: JSON.stringify({ mcpServers: { [name]: entry } }, null, 2),
  };
}

/** The config text each client needs for vibelane itself. */
export function clientConfig(
  client: Client,
  e: ServerEntry,
): { format: 'json' | 'toml' | 'command'; text: string; entry: unknown } {
  return serverConfig(client, 'vibelane', e.url ? { url: e.url } : local(e.version, e.extraArgs));
}

/** Replaces (or appends) the [mcp_servers.<name>] table, including its sub-tables, in a TOML text. */
export function mergeToml(existing: string, block: string, server = 'vibelane'): string {
  const lines = existing.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let skipping = false;
  let replaced = false;
  for (const line of lines) {
    const header = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/.exec(line);
    if (header) {
      const name = header[1]!.replace(/\s/g, '');
      const ours = name === `mcp_servers.${server}` || name.startsWith(`mcp_servers.${server}.`);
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
