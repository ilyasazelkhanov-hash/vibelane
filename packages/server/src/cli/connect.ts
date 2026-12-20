import { isDeepStrictEqual } from 'node:util';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION } from '../version.js';
import { json, readJson, readText, writeWithBackup } from './io.js';
import { m } from './messages.js';
import { CLIENTS, clientConfig, mergeToml, type Client } from './platform.js';

export interface ConnectOptions {
  dir: string;
  write: boolean;
  scope?: 'user' | 'project';
  url?: string;
  local?: boolean;
  home?: string;
  log?: (line: string) => void;
}

/** Where each client keeps its MCP config (only confirmed locations; see docs/PLATFORM-FACTS.md). */
export function configFile(
  client: Client,
  scope: 'user' | 'project',
  dir: string,
  home: string,
): string | null {
  if (client === 'claude') return scope === 'project' ? join(dir, '.mcp.json') : null;
  if (client === 'codex')
    return scope === 'project'
      ? join(dir, '.codex', 'config.toml')
      : join(process.env.CODEX_HOME ?? join(home, '.codex'), 'config.toml');
  if (client === 'antigravity')
    return scope === 'project'
      ? join(dir, '.agents', 'mcp_config.json')
      : join(home, '.gemini', 'config', 'mcp_config.json');
  return null;
}

const DEFAULT_SCOPE: Record<Client, 'user' | 'project'> = {
  claude: 'project',
  codex: 'user',
  antigravity: 'user',
  cursor: 'project',
  vscode: 'user',
};
const LABEL: Record<Client, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
  cursor: 'Cursor',
  vscode: 'VS Code',
};

function localEntry() {
  return {
    command: process.execPath,
    args: [fileURLToPath(new URL('../bin.js', import.meta.url))],
  };
}

/** Returns the config text for one client, with the local-checkout variant when asked. */
export function configFor(client: Client, opts: { url?: string; local?: boolean }) {
  const cfg = clientConfig(client, { version: VERSION, url: opts.url });
  if (!opts.local || opts.url) return cfg;
  const entry = localEntry();
  if (client === 'codex')
    return {
      ...cfg,
      text: `[mcp_servers.vibelane]\ncommand = ${JSON.stringify(entry.command)}\nargs = [${JSON.stringify(entry.args[0])}]\n`,
    };
  if (client === 'vscode')
    return {
      ...cfg,
      text: `code --add-mcp '${JSON.stringify({ name: 'vibelane', type: 'stdio', ...entry })}'`,
    };
  return { ...cfg, entry, text: json({ mcpServers: { vibelane: entry } }).trimEnd() };
}

export async function connect(target: string | undefined, o: ConnectOptions): Promise<number> {
  const log = o.log ?? console.log;
  if (!target || (target !== 'all' && !(CLIENTS as readonly string[]).includes(target))) {
    log(m('connectWhich'));
    return 1;
  }
  const clients = target === 'all' ? [...CLIENTS] : [target as Client];
  const home = o.home ?? homedir();
  let failed = 0;
  for (const client of clients) {
    const cfg = configFor(client, o);
    const scope = o.scope ?? DEFAULT_SCOPE[client];
    const file = configFile(client, scope, o.dir, home);
    if (clients.length > 1) log(`\n== ${LABEL[client]} ==`);
    if (cfg.format === 'command') log(m('connectRun'));
    else
      log(
        m('connectPut', { file: file ?? (client === 'cursor' ? '.cursor/mcp.json' : 'mcp.json') }),
      );
    log(cfg.text);
    if (client === 'cursor' || client === 'vscode')
      log(m('connectUnverified', { client: LABEL[client] }));

    if (!o.write) {
      if (file) log(m('connectOr', { client }));
      continue;
    }
    if (!file) {
      log(m('connectNoWrite', { client: LABEL[client] }));
      continue;
    }
    if (cfg.format === 'toml') {
      const before = readText(file) ?? '';
      const after = mergeToml(before, cfg.text);
      if (after === before) log(m('connectSame', { file }));
      else {
        const backup = writeWithBackup(file, after);
        log(m('connectWrote', { file }));
        if (backup) log(m('connectBackup', { file: backup }));
      }
      if (scope === 'project') log(m('codexTrust'));
    } else {
      let data: Record<string, unknown>;
      try {
        data = readJson(file) ?? {};
      } catch {
        log(m('connectBroken', { file }));
        failed++;
        continue;
      }
      const servers = (
        data.mcpServers && typeof data.mcpServers === 'object' ? data.mcpServers : {}
      ) as Record<string, unknown>;
      if (isDeepStrictEqual(servers.vibelane, cfg.entry)) {
        log(m('connectSame', { file }));
        continue;
      }
      data.mcpServers = { ...servers, vibelane: cfg.entry };
      const backup = writeWithBackup(file, json(data));
      log(m('connectWrote', { file }));
      if (backup) log(m('connectBackup', { file: backup }));
    }
    log(m('connectRestart', { client: LABEL[client] }));
  }
  return failed ? 1 : 0;
}
