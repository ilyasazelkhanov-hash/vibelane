import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { toPosix } from './paths.js';

export type Severity = 'high' | 'medium' | 'low';

export interface SecretRule {
  id: string;
  title: string;
  re: RegExp;
  severity: Severity;
}

// Our own rule set. Each pattern targets a well-known credential format.
export const SECRET_RULES: SecretRule[] = [
  {
    id: 'private-key',
    title: 'Private key',
    re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/,
    severity: 'high',
  },
  {
    id: 'aws-access-key',
    title: 'AWS access key',
    re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
    severity: 'high',
  },
  {
    id: 'github-token',
    title: 'GitHub token',
    re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/,
    severity: 'high',
  },
  {
    id: 'anthropic-key',
    title: 'Anthropic API key',
    re: /\bsk-ant-[A-Za-z0-9_-]{30,}/,
    severity: 'high',
  },
  {
    id: 'openai-key',
    title: 'OpenAI API key',
    re: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{40,}/,
    severity: 'high',
  },
  {
    id: 'stripe-live-key',
    title: 'Stripe live secret key',
    re: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/,
    severity: 'high',
  },
  {
    id: 'google-api-key',
    title: 'Google API key',
    re: /\bAIza[0-9A-Za-z_-]{35}\b/,
    severity: 'medium',
  },
  {
    id: 'slack-token',
    title: 'Slack token',
    re: /\bxox[abposr]-[A-Za-z0-9-]{10,}/,
    severity: 'high',
  },
  {
    id: 'telegram-bot-token',
    title: 'Telegram bot token',
    re: /\b[0-9]{8,10}:AA[A-Za-z0-9_-]{33}\b/,
    severity: 'high',
  },
  {
    id: 'database-url',
    title: 'Database URL with password',
    re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss):\/\/[^:\s/'"]+:[^@\s'"]{3,}@[^\s'"]+/,
    severity: 'high',
  },
  {
    id: 'jwt',
    title: 'JSON Web Token (may be a service key)',
    re: /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}/,
    severity: 'medium',
  },
  {
    id: 'generic-secret',
    title: 'Hard-coded secret value',
    re: /\b(?:api[_-]?key|secret|token|passw(?:or)?d|private[_-]?key|client[_-]?secret)["']?\s*[:=]\s*["']([^"'\s]{16,})["']/i,
    severity: 'medium',
  },
];

const PLACEHOLDER =
  /(?:your|example|placeholder|changeme|dummy|sample|xxxx|<[^>]+>|\$\{|process\.env|import\.meta\.env|os\.environ|\*\*\*)/i;

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.output',
  'coverage',
  '.venv',
  'venv',
  '__pycache__',
  '.turbo',
  '.vercel',
  '.cache',
  'vendor',
  'target',
  '.idea',
]);
const SKIP_FILES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'poetry.lock',
  'uv.lock',
  'Cargo.lock',
]);
const BINARY_EXT = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.ico',
  '.pdf',
  '.zip',
  '.gz',
  '.tgz',
  '.7z',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.mp3',
  '.mp4',
  '.mov',
  '.webm',
  '.wasm',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.bin',
  '.lockb',
  '.sqlite',
  '.db',
]);
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_FILES = 10_000;

export interface SecretFinding {
  file: string;
  line: number;
  rule: string;
  title: string;
  severity: Severity;
  preview: string;
}

function mask(value: string): string {
  return value.length <= 8 ? '****' : `${value.slice(0, 4)}…${'*'.repeat(6)}`;
}

/** Scans one text for secrets. Values are never returned, only a masked preview. */
export function scanText(text: string, file: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    if (line.length > 5000) return;
    let specific = false;
    for (const rule of SECRET_RULES) {
      if (rule.id === 'generic-secret' && specific) continue; // a named rule already explains this line
      const m = rule.re.exec(line);
      if (!m) continue;
      const value = m[1] ?? m[0];
      if (rule.id === 'generic-secret' && PLACEHOLDER.test(value)) continue;
      if (rule.id === 'database-url' && PLACEHOLDER.test(m[0])) continue;
      if (rule.id !== 'generic-secret' && rule.id !== 'jwt') specific = true;
      findings.push({
        file,
        line: i + 1,
        rule: rule.id,
        title: rule.title,
        severity: rule.severity,
        preview: mask(value),
      });
    }
  });
  return findings;
}

export function scanTree(
  root: string,
  start: string,
): { files: number; findings: SecretFinding[]; truncated: boolean } {
  const findings: SecretFinding[] = [];
  let files = 0;
  let truncated = false;
  const stack = [start];
  while (stack.length) {
    const dir = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const abs = join(dir, e.name);
      if (e.isSymbolicLink()) continue; // never follow links (they may point outside the project)
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) stack.push(abs);
        continue;
      }
      if (!e.isFile() || SKIP_FILES.has(e.name) || BINARY_EXT.has(extname(e.name).toLowerCase()))
        continue;
      if (files >= MAX_FILES) {
        truncated = true;
        break;
      }
      try {
        if (lstatSync(abs).size > MAX_FILE_BYTES) continue;
        const text = readFileSync(abs, 'utf8');
        if (text.includes('\u0000')) continue;
        files++;
        findings.push(...scanText(text, toPosix(relative(root, abs))));
      } catch {
        // unreadable file: skip
      }
    }
  }
  return { files, findings, truncated };
}
