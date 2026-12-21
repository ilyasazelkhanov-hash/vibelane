import { isDeepStrictEqual } from 'node:util';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VibeError } from '../errors.js';
import { detectLang } from '../i18n.js';
import { findProfiles, loadProfiles, profileServer, type Profile } from '../profiles.js';
import { VERSION } from '../version.js';
import { json, readJson, readText, writeWithBackup } from './io.js';
import { m, type CliKey } from './messages.js';
import { CLIENTS, clientConfig, mergeToml, serverConfig, type Client } from './platform.js';

export interface ConnectOptions {
  dir: string;
  write: boolean;
  scope?: 'user' | 'project';
  url?: string;
  local?: boolean;
  /** Integration profiles from registry/integrations.json, e.g. ['supabase']. */
  profiles?: string[];
  /** Limits a profile to one project (Supabase project ref, Neon project id, Sentry org/project). */
  project?: string;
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

type Cfg = ReturnType<typeof clientConfig>;

function localEntry(extra: string[]) {
  return {
    command: process.execPath,
    args: [fileURLToPath(new URL('../bin.js', import.meta.url)), ...extra],
  };
}

/** Returns the config text for vibelane in one client, with the local-checkout variant when asked. */
export function configFor(
  client: Client,
  opts: { url?: string; local?: boolean; extraArgs?: string[] },
): Cfg {
  const extra = opts.extraArgs ?? [];
  if (opts.local && !opts.url) return serverConfig(client, 'vibelane', localEntry(extra));
  return clientConfig(client, { version: VERSION, url: opts.url, extraArgs: extra });
}

const say = (p: Profile, field: 'safety' | 'fallback') => p[field][detectLang()];

/** Prints every profile: what it may do, what works without it, and where the facts come from. */
export function listProfiles(log: (line: string) => void): number {
  log(m('profilesTitle'));
  for (const p of loadProfiles()) {
    log(`\n${p.id} — ${p.name} (${p.permissions}, ${p.status})`);
    log(`  ${m('profileSafety', { text: say(p, 'safety') })}`);
    log(`  ${m('profileFallback', { text: say(p, 'fallback') })}`);
    log(`  ${m('profileSource', { date: p.verified_at, url: p.source_url })}`);
  }
  log(`\n${m('profilesHow')}`);
  return 0;
}

interface Planned {
  name: string;
  profile?: Profile;
  cfg: Cfg;
}

/** vibelane itself plus the provider servers that the chosen profiles add, for one client. */
function plan(client: Client, o: ConnectOptions, chosen: Profile[]): Planned[] {
  const vibeArgs = chosen.filter((p) => p.kind === 'vibelane').flatMap((p) => p.server_args ?? []);
  const merged = vibeArgs.length
    ? [`--profiles=${vibeArgs.map((a) => a.replace(/^--profiles=/, '')).join(',')}`]
    : [];
  const out: Planned[] = [
    { name: 'vibelane', cfg: configFor(client, { ...o, extraArgs: merged }) },
  ];
  for (const p of chosen) {
    const spec = profileServer(p, o.project);
    if (spec && p.server_name)
      out.push({ name: p.server_name, profile: p, cfg: serverConfig(client, p.server_name, spec) });
  }
  return out;
}

function writeOne(
  file: string,
  item: Planned,
  log: (line: string) => void,
): 'changed' | 'same' | 'broken' {
  if (item.cfg.format === 'toml') {
    const before = readText(file) ?? '';
    const after = mergeToml(before, item.cfg.text, item.name);
    if (after === before) {
      log(m('connectSame', { file }));
      return 'same';
    }
    const backup = writeWithBackup(file, after);
    log(m('connectWrote', { file }));
    if (backup) log(m('connectBackup', { file: backup }));
    return 'changed';
  }
  let data: Record<string, unknown>;
  try {
    data = readJson(file) ?? {};
  } catch {
    log(m('connectBroken', { file }));
    return 'broken';
  }
  const servers = (
    data.mcpServers && typeof data.mcpServers === 'object' ? data.mcpServers : {}
  ) as Record<string, unknown>;
  if (isDeepStrictEqual(servers[item.name], item.cfg.entry)) {
    log(m('connectSame', { file }));
    return 'same';
  }
  data.mcpServers = { ...servers, [item.name]: item.cfg.entry };
  const backup = writeWithBackup(file, json(data));
  log(m('connectWrote', { file }));
  if (backup) log(m('connectBackup', { file: backup }));
  return 'changed';
}

/** The profile flags to repeat in the --write hint. */
function repeatArgs(o: ConnectOptions): string {
  let s = o.profiles?.length ? ` --profile ${o.profiles.join(',')}` : '';
  if (o.project) s += ` --project ${o.project}`;
  return s;
}

function authHint(client: Client, name: string): string {
  const key = (
    client === 'claude' || client === 'codex' || client === 'antigravity'
      ? `profileAuth${client}`
      : 'profileAuthother'
  ) as CliKey;
  return m(key, { name });
}

export async function connect(target: string | undefined, o: ConnectOptions): Promise<number> {
  const log = o.log ?? console.log;
  if (target === 'profiles') return listProfiles(log);
  if (!target || (target !== 'all' && !(CLIENTS as readonly string[]).includes(target))) {
    log(m('connectWhich'));
    return 1;
  }
  const chosen = findProfiles(o.profiles ?? []);
  if (o.project !== undefined && chosen.filter((p) => p.scope).length !== 1)
    throw new VibeError('bad_project', m('profileProjectOne'), m('profilesHow'));
  for (const p of chosen.filter((x) => x.kind === 'suggestion')) {
    log(m('profileSuggest', { id: p.id }));
    for (const s of p.suggest ?? []) log(`  - ${s.name} (${s.license}): ${s.role} — ${s.url}`);
  }

  const clients = target === 'all' ? [...CLIENTS] : [target as Client];
  const home = o.home ?? homedir();
  let failed = 0;
  for (const client of clients) {
    const scope = o.scope ?? DEFAULT_SCOPE[client];
    const file = configFile(client, scope, o.dir, home);
    const items = plan(client, o, chosen);
    if (clients.length > 1) log(`\n== ${LABEL[client]} ==`);
    for (const item of items) {
      if (item.profile) {
        log(`\n# ${item.profile.name}`);
        log(m('profileSafety', { text: say(item.profile, 'safety') }));
      }
      if (item.cfg.format === 'command') log(m('connectRun'));
      else
        log(
          m('connectPut', {
            file: file ?? (client === 'cursor' ? '.cursor/mcp.json' : 'mcp.json'),
          }),
        );
      log(item.cfg.text);
      if (item.profile?.auth === 'oauth') {
        log(authHint(client, item.name));
        log(m('profileNoKeys'));
      }
    }
    if (client === 'cursor' || client === 'vscode')
      log(m('connectUnverified', { client: LABEL[client] }));

    if (!o.write) {
      if (file) log(m('connectOr', { client, args: repeatArgs(o) }));
      continue;
    }
    if (!file) {
      log(m('connectNoWrite', { client: LABEL[client] }));
      continue;
    }
    let broken = false;
    for (const item of items) {
      if (writeOne(file, item, log) === 'broken') {
        broken = true;
        break;
      }
    }
    if (broken) {
      failed++;
      continue;
    }
    if (client === 'codex' && scope === 'project') log(m('codexTrust'));
    log(m('connectRestart', { client: LABEL[client] }));
  }
  return failed ? 1 : 0;
}
