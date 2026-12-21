// Checks plugin manifests, skills and agent instructions against the rules in docs/PLATFORM-FACTS.md.
// Usage: node scripts/validate.mjs [repoRoot]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import Ajv07 from 'ajv';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const SCHEMAS = resolve(HERE, '..', 'schemas');

export const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const RESERVED_PREFIXES = [
  'claude-',
  'anthropic-',
  'anthropics-',
  'cc-plugin-',
  'openai-',
  'codex-',
  'gemini-',
  'google-',
];
export const RESERVED_NAMES = ['claude', 'anthropic', 'claude-code', 'claude-mods'];
export const SKILL_KEYS = [
  'name',
  'description',
  'license',
  'compatibility',
  'metadata',
  'allowed-tools',
];
export const AGENTS_MAX_BYTES = 32 * 1024;
export const AGENTS_MAX_LINES = 200;
export const SKILL_MAX_LINES = 200;

const MANIFESTS = {
  claude: '.claude-plugin/plugin.json',
  claudeMarket: '.claude-plugin/marketplace.json',
  portable: 'plugin.json',
  codex: '.codex-plugin/plugin.json',
  codexMarket: '.agents/plugins/marketplace.json',
  antigravity: '.antigravity-plugin/plugin.json',
};

function loadSchema(file) {
  return JSON.parse(readFileSync(join(SCHEMAS, file), 'utf8'));
}

/** Parses the YAML frontmatter subset our skills use: `key: value` and one level of nested maps. */
export function parseFrontmatter(text) {
  const normalized = text.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return null;
  const end = normalized.indexOf('\n---', 4);
  if (end === -1) return null;
  const data = {};
  let parent = null;
  for (const line of normalized.slice(4, end).split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const nested = /^ {2,}([^:]+):\s*(.*)$/.exec(line);
    if (nested && parent) {
      data[parent][nested[1].trim()] = unquote(nested[2]);
      continue;
    }
    const top = /^([^\s:][^:]*):\s*(.*)$/.exec(line);
    if (!top) return null;
    const key = top[1].trim();
    if (top[2] === '') {
      data[key] = {};
      parent = key;
    } else {
      data[key] = unquote(top[2]);
      parent = null;
    }
  }
  return data;
}

function unquote(v) {
  const s = v.trim();
  return /^(['"]).*\1$/.test(s) ? s.slice(1, -1) : s;
}

function checkPluginName(name, where, errors) {
  if (typeof name !== 'string' || !KEBAB.test(name)) {
    errors.push(`${where}: name "${name}" must be kebab-case (a-z, 0-9, -)`);
    return;
  }
  if (RESERVED_NAMES.includes(name) || RESERVED_PREFIXES.some((p) => name.startsWith(p))) {
    errors.push(`${where}: name "${name}" uses a reserved name or prefix`);
  }
}

/** registry/integrations.json: schema, unique ids, evidence for "tested", every profile in FREE-SERVICES.md. */
export function checkRegistry(root, ajv, errors) {
  const rel = 'registry/integrations.json';
  const file = join(root, rel);
  if (!existsSync(file)) return errors.push(`${rel}: file is missing`);
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    return errors.push(`${rel}: invalid JSON (${e.message})`);
  }
  const validate = ajv.compile(loadSchema('registry.schema.json'));
  if (!validate(data)) {
    for (const err of validate.errors)
      errors.push(`${rel}: ${err.instancePath || '/'} ${err.message}`);
    return;
  }
  const seen = new Set();
  const free = existsSync(join(root, 'docs', 'FREE-SERVICES.md'))
    ? readFileSync(join(root, 'docs', 'FREE-SERVICES.md'), 'utf8')
    : null;
  if (free === null) errors.push('docs/FREE-SERVICES.md: file is missing');
  for (const p of data.profiles) {
    if (seen.has(p.id)) errors.push(`${rel}: duplicate profile id ${p.id}`);
    seen.add(p.id);
    if (p.status === 'tested' && !['local-smoke', 'project-tested'].includes(p.verified_scope))
      errors.push(`${rel}: ${p.id} is "tested" but verified_scope is ${p.verified_scope}`);
    if (free !== null && !free.includes(`\`${p.id}\``))
      errors.push(`docs/FREE-SERVICES.md: profile \`${p.id}\` is not described`);
  }
}

/** Release files: server.json (MCP Registry), the MCPB manifest, npm metadata and the Docker label agree. */
export function checkRelease(root, errors) {
  const read = (rel) => {
    const file = join(root, rel);
    if (!existsSync(file)) {
      errors.push(`${rel}: file is missing`);
      return null;
    }
    try {
      return rel.endsWith('.json')
        ? JSON.parse(readFileSync(file, 'utf8'))
        : readFileSync(file, 'utf8');
    } catch (e) {
      errors.push(`${rel}: invalid JSON (${e.message})`);
      return null;
    }
  };
  const server = read('server.json');
  const pkg = read('packages/server/package.json');
  const mcpb = read('mcpb/manifest.json');
  const docker = read('Dockerfile');
  const plugin = read('.claude-plugin/plugin.json');
  if (!server || !pkg || !mcpb || docker === null) return;
  const ajv = new Ajv07({ strict: false, allErrors: true, validateFormats: false });
  const validate = ajv.compile(loadSchema('server.2025-12-11.schema.json'));
  if (!validate(server))
    for (const err of validate.errors ?? [])
      errors.push(`server.json: ${err.instancePath || '/'} ${err.message}`);
  if (pkg.mcpName !== server.name)
    errors.push(
      `packages/server/package.json: mcpName "${pkg.mcpName}" must equal server.json name "${server.name}"`,
    );
  if (!docker.includes(`io.modelcontextprotocol.server.name="${server.name}"`))
    errors.push(`Dockerfile: LABEL io.modelcontextprotocol.server.name must be "${server.name}"`);
  const versions = {
    'packages/server/package.json': pkg.version,
    'server.json': server.version,
    'mcpb/manifest.json': mcpb.version,
    '.claude-plugin/plugin.json': plugin?.version,
  };
  for (const p of server.packages ?? []) {
    if (p.registryType === 'npm') {
      versions['server.json npm package'] = p.version;
      if (p.identifier !== pkg.name)
        errors.push(`server.json: npm identifier must be "${pkg.name}"`);
    }
    if (p.registryType === 'oci')
      versions['server.json oci tag'] = String(p.identifier).split(':').pop();
  }
  if (new Set(Object.values(versions)).size > 1)
    errors.push(
      `versions differ: ${Object.entries(versions)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ')}`,
    );
  for (const key of ['manifest_version', 'name', 'version', 'description'])
    if (typeof mcpb[key] !== 'string') errors.push(`mcpb/manifest.json: ${key} is required`);
  if (typeof mcpb.author?.name !== 'string')
    errors.push('mcpb/manifest.json: author.name is required');
  if (mcpb.server?.type !== 'node' || typeof mcpb.server?.entry_point !== 'string')
    errors.push('mcpb/manifest.json: server must be type node with an entry_point');
}

export function validateRepo(root) {
  const errors = [];
  const warnings = [];
  const read = (rel) => readFileSync(join(root, rel), 'utf8');
  const json = {};

  for (const [key, rel] of Object.entries(MANIFESTS)) {
    if (!existsSync(join(root, rel))) {
      errors.push(`${rel}: file is missing`);
      continue;
    }
    try {
      json[key] = JSON.parse(read(rel));
    } catch (e) {
      errors.push(`${rel}: invalid JSON (${e.message})`);
    }
  }

  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const schemaChecks = [
    ['portable', 'agent-plugins.1.0.0.schema.json'],
    ['antigravity', 'antigravity-plugin.v1.schema.json'],
  ];
  for (const [key, file] of schemaChecks) {
    if (!json[key]) continue;
    const validate = ajv.compile(loadSchema(file));
    if (!validate(json[key])) {
      for (const err of validate.errors) {
        errors.push(`${MANIFESTS[key]}: ${err.instancePath || '/'} ${err.message}`);
      }
    }
  }

  checkRegistry(root, ajv, errors);

  for (const key of ['claude', 'portable', 'codex', 'antigravity']) {
    if (json[key]) checkPluginName(json[key].name, MANIFESTS[key], errors);
  }
  if (json.claude?.author && typeof json.claude.author.name !== 'string') {
    errors.push(`${MANIFESTS.claude}: author.name is required when author is set`);
  }

  const names = new Set(
    ['claude', 'portable', 'codex', 'antigravity'].map((k) => json[k]?.name).filter(Boolean),
  );
  if (names.size > 1)
    errors.push(`plugin names differ between manifests: ${[...names].join(', ')}`);
  const versions = new Set(
    ['claude', 'portable', 'codex', 'antigravity'].map((k) => json[k]?.version).filter(Boolean),
  );
  if (versions.size > 1)
    errors.push(`plugin versions differ between manifests: ${[...versions].join(', ')}`);
  const pluginName = json.claude?.name;

  if (json.claudeMarket) {
    const m = json.claudeMarket;
    const where = MANIFESTS.claudeMarket;
    if (typeof m.name !== 'string') errors.push(`${where}: name is required`);
    else checkPluginName(m.name, where, errors);
    if (typeof m.owner?.name !== 'string') errors.push(`${where}: owner.name is required`);
    if (!Array.isArray(m.plugins) || m.plugins.length === 0)
      errors.push(`${where}: plugins must be a non-empty array`);
    for (const p of m.plugins ?? []) {
      if (typeof p.name !== 'string' || p.source === undefined)
        errors.push(`${where}: each plugin needs name and source`);
      if (typeof p.source === 'string' && p.source.includes('..'))
        errors.push(`${where}: source must not contain ".."`);
    }
    if (pluginName && !m.plugins?.some((p) => p.name === pluginName)) {
      errors.push(`${where}: does not list plugin "${pluginName}"`);
    }
  }

  if (json.codexMarket) {
    const m = json.codexMarket;
    const where = MANIFESTS.codexMarket;
    if (typeof m.name !== 'string') errors.push(`${where}: name is required`);
    for (const p of m.plugins ?? []) {
      if (typeof p.name !== 'string') errors.push(`${where}: plugin entry needs name`);
      if (
        p.source?.source !== 'local' ||
        typeof p.source?.path !== 'string' ||
        !p.source.path.startsWith('./')
      ) {
        errors.push(`${where}: source must be {"source":"local","path":"./..."}`);
      } else if (p.source.path.includes('..')) {
        errors.push(`${where}: source.path must stay inside the repository`);
      }
      if (!p.policy?.installation || !p.policy?.authentication)
        errors.push(`${where}: policy.installation and policy.authentication are required`);
      if (typeof p.category !== 'string') errors.push(`${where}: category is required`);
    }
    if (pluginName && !m.plugins?.some((p) => p.name === pluginName)) {
      errors.push(`${where}: does not list plugin "${pluginName}"`);
    }
  }

  if (existsSync(join(root, 'bin'))) {
    errors.push('bin/: a bin directory at the plugin root blocks install on claude.ai and Cowork');
  }

  // Skills
  const skillsDir = join(root, 'skills');
  const skillDirs = existsSync(skillsDir)
    ? readdirSync(skillsDir).filter((d) => statSync(join(skillsDir, d)).isDirectory())
    : [];
  if (skillDirs.length === 0) warnings.push('skills/: no skills found');
  for (const dir of skillDirs) {
    const rel = `skills/${dir}/SKILL.md`;
    if (!existsSync(join(root, rel))) {
      errors.push(`${rel}: file is missing`);
      continue;
    }
    const text = read(rel);
    const fm = parseFrontmatter(text);
    if (!fm) {
      errors.push(`${rel}: missing or unreadable frontmatter`);
      continue;
    }
    for (const key of Object.keys(fm)) {
      if (!SKILL_KEYS.includes(key))
        errors.push(`${rel}: frontmatter key "${key}" breaks loading on claude.ai and the API`);
    }
    const name = fm.name;
    if (typeof name !== 'string' || name.length < 1 || name.length > 64 || !KEBAB.test(name)) {
      errors.push(`${rel}: name must be 1-64 chars of a-z, 0-9 and single hyphens`);
    } else if (name !== dir) {
      errors.push(`${rel}: name "${name}" must match its folder "${dir}"`);
    }
    if (
      typeof fm.description !== 'string' ||
      fm.description.length < 1 ||
      fm.description.length > 1024
    ) {
      errors.push(`${rel}: description must be 1-1024 characters`);
    }
    if (
      fm.compatibility !== undefined &&
      (typeof fm.compatibility !== 'string' || fm.compatibility.length > 500)
    ) {
      errors.push(`${rel}: compatibility must be a string of at most 500 characters`);
    }
    if (
      fm.metadata !== undefined &&
      (typeof fm.metadata !== 'object' ||
        Object.values(fm.metadata).some((v) => typeof v !== 'string'))
    ) {
      errors.push(`${rel}: metadata must be a map of strings`);
    }
    const lines = text.replace(/\r\n/g, '\n').trimEnd().split('\n').length;
    if (lines > SKILL_MAX_LINES) errors.push(`${rel}: ${lines} lines, limit is ${SKILL_MAX_LINES}`);
  }

  // Agent instructions
  if (!existsSync(join(root, 'AGENTS.md'))) {
    errors.push('AGENTS.md: file is missing');
  } else {
    const agents = read('AGENTS.md');
    const bytes = Buffer.byteLength(agents, 'utf8');
    if (bytes > AGENTS_MAX_BYTES)
      errors.push(`AGENTS.md: ${bytes} bytes, Codex reads at most ${AGENTS_MAX_BYTES}`);
    const lines = agents.replace(/\r\n/g, '\n').trimEnd().split('\n').length;
    if (lines > AGENTS_MAX_LINES)
      errors.push(`AGENTS.md: ${lines} lines, limit is ${AGENTS_MAX_LINES}`);
  }
  if (!existsSync(join(root, 'CLAUDE.md'))) {
    errors.push(
      'CLAUDE.md: file is missing (Claude Code ignores AGENTS.md only when CLAUDE.md exists, so it must import it)',
    );
  } else if (read('CLAUDE.md').trim() !== '@AGENTS.md') {
    errors.push('CLAUDE.md: must contain exactly one line "@AGENTS.md"');
  }

  checkRelease(root, errors);

  return { errors, warnings, skills: skillDirs.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? join(HERE, '..'));
  const { errors, warnings, skills } = validateRepo(root);
  for (const w of warnings) console.warn(`warning: ${w}`);
  for (const e of errors) console.error(`error: ${e}`);
  if (errors.length > 0) {
    console.error(`\n${errors.length} problem(s) found.`);
    process.exit(1);
  }
  console.log(`All manifests valid: Claude Code, Codex, Antigravity. Skills checked: ${skills}.`);
}
