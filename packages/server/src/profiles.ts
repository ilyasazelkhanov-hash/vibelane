import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VibeError } from './errors.js';
import { pick } from './i18n.js';

/** One entry of registry/integrations.json (see schemas/registry.schema.json). */
export interface Profile {
  id: string;
  name: string;
  kind: 'mcp-remote' | 'mcp-local' | 'vibelane' | 'suggestion';
  source_url: string;
  license: string;
  server_name?: string;
  url?: string;
  query?: Record<string, string>;
  scope?: { kind: 'query' | 'path'; name?: string; hint: string };
  command?: string;
  args?: string[];
  server_args?: string[];
  suggest?: { name: string; url: string; license: string; role: string }[];
  auth: 'oauth' | 'none' | 'unknown';
  permissions: 'read' | 'read-write' | 'test-only';
  risk: 'low' | 'medium' | 'high';
  safety: { en: string; ru: string };
  fallback: { en: string; ru: string };
  status: string;
  verified_scope: string;
  verified_at: string;
}

/** What a client needs to start one server: a remote address or a local command. */
export type ServerSpec = { url: string } | { command: string; args: string[] };

/** The registry ships inside the package (dist/registry, copied at build); VIBELANE_REGISTRY overrides it. */
export function registryFile(): string {
  if (process.env.VIBELANE_REGISTRY) return process.env.VIBELANE_REGISTRY;
  const packaged = fileURLToPath(new URL('./registry/integrations.json', import.meta.url));
  if (existsSync(packaged)) return packaged;
  return fileURLToPath(new URL('../../../registry/integrations.json', import.meta.url));
}

export function loadProfiles(file = registryFile()): Profile[] {
  const data = JSON.parse(readFileSync(file, 'utf8')) as { profiles?: Profile[] };
  return data.profiles ?? [];
}

export function findProfiles(ids: string[], all = loadProfiles()): Profile[] {
  return ids.map((id) => {
    const p = all.find((x) => x.id === id);
    if (!p)
      throw new VibeError(
        'unknown_profile',
        pick(`Профиль «${id}» не найден.`, `There is no profile "${id}".`),
        pick(
          `Есть: ${all.map((x) => x.id).join(', ')}. Список с пояснениями: vibelane connect profiles`,
          `Available: ${all.map((x) => x.id).join(', ')}. Details: vibelane connect profiles`,
        ),
      );
    return p;
  });
}

const SCOPE_VALUE = /^[A-Za-z0-9._-]{1,100}(\/[A-Za-z0-9._-]{1,100})?$/;

/** The provider's own server for a profile, with read-only options and an optional project scope. */
export function profileServer(p: Profile, project?: string): ServerSpec | null {
  if (
    project !== undefined &&
    (!SCOPE_VALUE.test(project) || project.split('/').some((seg) => /^\.+$/.test(seg)))
  )
    throw new VibeError(
      'bad_project',
      pick(`Неподходящее имя проекта: «${project}».`, `Unusable project name: "${project}".`),
      pick(
        'Используйте только латиницу, цифры, точку, дефис и подчёркивание (для Sentry: организация/проект).',
        'Use only letters, digits, dot, dash and underscore (for Sentry: organization/project).',
      ),
    );
  if (p.kind === 'mcp-local' && p.command && p.args) return { command: p.command, args: p.args };
  if (p.kind !== 'mcp-remote' || !p.url) return null;
  const url = new URL(p.url);
  if (project && p.scope?.kind === 'path')
    url.pathname = `${url.pathname.replace(/\/$/, '')}/${project}`;
  for (const [k, v] of Object.entries(p.query ?? {})) url.searchParams.set(k, v);
  if (project && p.scope?.kind === 'query' && p.scope.name)
    url.searchParams.set(p.scope.name, project);
  return { url: url.toString() };
}

/** Profiles turned on for this server process: --profiles=a,b or VIBELANE_PROFILES=a,b. */
export function enabledProfiles(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const flag = argv.find((a) => a.startsWith('--profiles='))?.slice('--profiles='.length);
  const raw = flag ?? env.VIBELANE_PROFILES ?? '';
  return raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}
