// Static checks of the code (SAST): Semgrep CE when it is installed, plus a small built-in rule set
// that always runs. The built-in rules target holes that generated apps often ship with.
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { hasProgram, run } from '../exec.js';
import { pick } from '../i18n.js';
import { listFiles } from '../secrets.js';

export interface CodeFinding {
  file: string;
  line: number;
  rule: string;
  severity: 'high' | 'medium' | 'low';
  fix: string;
}

interface CodeRule {
  id: string;
  re: RegExp;
  severity: CodeFinding['severity'];
  langs: 'js' | 'py' | 'any';
  fix: [string, string];
  /** Only in code that runs in the browser. */
  clientOnly?: boolean;
}

const JS = new Set([
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.mjs',
  '.cjs',
  '.vue',
  '.svelte',
  '.astro',
  '.html',
]);
const PY = new Set(['.py']);

export const CODE_RULES: CodeRule[] = [
  {
    id: 'eval',
    re: /(?<![\w.])eval\s*\(\s*(?!['"`])|new\s+Function\s*\(/,
    severity: 'high',
    langs: 'js',
    fix: [
      'Не выполняйте строки как код (eval, new Function). Разберите данные через JSON.parse или явную логику.',
      'Do not run strings as code (eval, new Function). Parse data with JSON.parse or explicit logic.',
    ],
  },
  {
    id: 'shell-injection',
    re: /\b(?:exec|execSync|spawnSync|spawn)\s*\(\s*(?:`[^`]*\$\{|['"][^'"]*['"]\s*\+)|shell\s*:\s*true/,
    severity: 'high',
    langs: 'js',
    fix: [
      'Не собирайте команду из строк: используйте execFile с массивом аргументов и без shell.',
      'Do not build shell commands from strings: use execFile with an argument array and no shell.',
    ],
  },
  {
    id: 'sql-injection',
    re: /\b(?:query|execute|raw|queryRawUnsafe|executeRawUnsafe|unsafe)\s*\(\s*`[^`]*\b(?:select|insert|update|delete|where)\b[^`]*\$\{|['"]\s*(?:select|insert|update|delete)\b[^'"]*['"]\s*\+\s*\w/i,
    severity: 'high',
    langs: 'any',
    fix: [
      'Передавайте значения в SQL параметрами ($1, ?), а не вставкой в строку.',
      'Pass values to SQL as parameters ($1, ?), never by building the string.',
    ],
  },
  {
    id: 'sql-injection-py',
    re: /\.execute\s*\(\s*(?:f['"]|['"][^'"]*['"]\s*(?:%|\+|\.format))/,
    severity: 'high',
    langs: 'py',
    fix: [
      'Передавайте значения параметрами: cursor.execute("... %s", (value,)).',
      'Pass values as parameters: cursor.execute("... %s", (value,)).',
    ],
  },
  {
    id: 'shell-injection-py',
    re: /subprocess\.\w+\([^)]*shell\s*=\s*True|os\.system\s*\(/,
    severity: 'high',
    langs: 'py',
    fix: [
      'Вызывайте subprocess.run со списком аргументов и без shell=True.',
      'Call subprocess.run with a list of arguments and without shell=True.',
    ],
  },
  {
    id: 'unsafe-html',
    re: /\.(?:innerHTML|outerHTML)\s*=\s*(?!\s*['"`][^'"`$]*['"`]\s*;?\s*$)|dangerouslySetInnerHTML|v-html=|\{@html\s/,
    severity: 'medium',
    langs: 'js',
    fix: [
      'Вставляйте текст через textContent или экранирование; HTML от пользователя чистите (например, DOMPurify).',
      'Insert text with textContent or escaping; sanitize user HTML (for example with DOMPurify).',
    ],
  },
  {
    id: 'secret-key-in-client',
    re: /SERVICE_ROLE(?:_KEY)?\b|SUPABASE_SECRET_KEY|['"]service_role['"]/,
    severity: 'high',
    langs: 'js',
    clientOnly: true,
    fix: [
      'Секретный ключ Supabase (service_role / sb_secret) нельзя использовать в браузере: он обходит RLS. В браузере — только публичный ключ, секретный — на сервере.',
      'The Supabase secret key (service_role / sb_secret) must never be used in the browser: it bypasses RLS. Use the publishable key in the browser and keep the secret one on the server.',
    ],
  },
  {
    id: 'tls-off',
    re: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0|verify\s*=\s*False/,
    severity: 'medium',
    langs: 'any',
    fix: [
      'Не отключайте проверку сертификатов HTTPS.',
      'Do not turn off HTTPS certificate checks.',
    ],
  },
  {
    id: 'jwt-none',
    re: /algorithms?\s*[:=]\s*\[?\s*['"]none['"]|verify_signature['"]?\s*:\s*False/i,
    severity: 'high',
    langs: 'any',
    fix: [
      'Проверяйте подпись токена; алгоритм "none" запрещён.',
      'Verify the token signature; the "none" algorithm is not allowed.',
    ],
  },
  {
    id: 'cors-any-origin',
    re: /Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*['"]|origin\s*:\s*['"]\*['"]/,
    severity: 'low',
    langs: 'any',
    fix: [
      'Разрешайте запросы только со своего домена, особенно если есть вход или куки.',
      'Allow requests only from your own domain, especially with sign-in or cookies.',
    ],
  },
];

const TEST_PATH = /(^|\/)(test|tests|__tests__|spec|e2e|fixtures)\/|\.(test|spec)\.[a-z]+$/i;
const SERVER_PATH =
  /(^|\/)(api|server|functions|supabase|backend|scripts|lib\/server)\/|\.server\.[a-z]+$|(^|\/)(middleware|route)\.[jt]s$/i;

export function scanCodeText(text: string, file: string): CodeFinding[] {
  const ext = extname(file).toLowerCase();
  const lang = JS.has(ext) ? 'js' : PY.has(ext) ? 'py' : null;
  if (!lang) return [];
  const out: CodeFinding[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    // Skip comments and rule tables like this one (a line that only defines a regular expression).
    if (line.length > 2000 || /^\s*(\/\/|#|\*)/.test(line) || /^\s*re:\s*\//.test(line)) return;
    for (const r of CODE_RULES) {
      if (r.langs !== 'any' && r.langs !== lang) continue;
      if (r.clientOnly && SERVER_PATH.test(file)) continue;
      if (!r.re.test(line)) continue;
      out.push({ file, line: i + 1, rule: r.id, severity: r.severity, fix: pick(...r.fix) });
    }
  });
  return out;
}

export function builtinCodeScan(root: string, dir: string): CodeFinding[] {
  const out: CodeFinding[] = [];
  for (const file of listFiles(root, dir)) {
    if (TEST_PATH.test(file)) continue;
    const ext = extname(file).toLowerCase();
    if (!JS.has(ext) && !PY.has(ext)) continue;
    let text: string;
    try {
      text = readFileSync(join(root, file), 'utf8');
    } catch {
      continue;
    }
    if (text.length > 1024 * 1024) continue;
    out.push(...scanCodeText(text, file));
  }
  return out;
}

interface SemgrepResult {
  check_id?: string;
  path?: string;
  start?: { line?: number };
  extra?: { severity?: string; message?: string };
}

/** Semgrep CE, only when installed and not turned off (VIBELANE_SEMGREP=off). Never installs it. */
export async function semgrepScan(root: string, dir: string): Promise<CodeFinding[] | null> {
  if (process.env.VIBELANE_SEMGREP === 'off' || (await hasProgram('semgrep')) === null) return null;
  const r = await run(
    'semgrep',
    ['scan', '--config', 'p/default', '--json', '--metrics=off', '--quiet', '.'],
    { cwd: dir, timeoutMs: 5 * 60_000, maxBuffer: 32 * 1024 * 1024 },
  );
  if (r.exitCode !== 0 && r.exitCode !== 1) return null;
  let data: { results?: SemgrepResult[] };
  try {
    data = JSON.parse(r.stdout) as { results?: SemgrepResult[] };
  } catch {
    return null;
  }
  const sev = (s?: string): CodeFinding['severity'] =>
    s === 'ERROR' ? 'high' : s === 'WARNING' ? 'medium' : 'low';
  const prefix = dir === root ? '' : `${dir.slice(root.length + 1).replace(/\\/g, '/')}/`;
  return (data.results ?? []).map((x) => ({
    file: `${prefix}${(x.path ?? '').replace(/\\/g, '/')}`,
    line: x.start?.line ?? 0,
    rule: `semgrep:${(x.check_id ?? 'rule').split('.').pop()}`,
    severity: sev(x.extra?.severity),
    fix: (x.extra?.message ?? '').replace(/\s+/g, ' ').slice(0, 240),
  }));
}
