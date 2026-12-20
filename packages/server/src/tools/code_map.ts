import { readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import * as z from 'zod/v4';
import { VibeError } from '../errors.js';
import { run } from '../exec.js';
import { git, isGitRepo } from '../git.js';
import { pick } from '../i18n.js';
import { isDirectory, resolveInside, toPosix } from '../paths.js';
import { listFiles } from '../secrets.js';
import { defineTool } from '../tool.js';

const KEY_FILE =
  /^(package\.json|pyproject\.toml|requirements\.txt|README(\.\w+)?|AGENTS\.md|SPEC\.md|TASKS\.md|tsconfig\.json|(vite|next|astro|nuxt|svelte|tailwind)\.config\.\w+|wrangler\.(toml|jsonc?)|Dockerfile|index\.html|(src\/)?(index|main|app|server)\.(ts|tsx|js|jsx|mjs|py)|app\/(page|layout)\.(tsx|jsx|ts|js)|pages\/index\.(tsx|jsx|ts|js)|supabase\/migrations\/[^/]+)$/i;

async function projectFiles(root: string, dir: string): Promise<string[]> {
  if (await isGitRepo(dir)) {
    const r = await git(dir, [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '-z',
      '--',
      '.',
    ]);
    if (r.exitCode === 0)
      return r.stdout
        .split('\0')
        .filter(Boolean)
        .map((f) => toPosix(relative(root, join(dir, f))));
  }
  return listFiles(root, dir);
}

const match = z.object({ file: z.string(), line: z.number(), text: z.string() });
const output = z.object({
  mode: z.enum(['map', 'search']),
  files: z.number(),
  folders: z.array(z.string()).optional(),
  languages: z.array(z.string()).optional(),
  key_files: z.array(z.string()).optional(),
  matches: z.array(match).optional(),
  truncated: z.boolean(),
  next_step: z.string(),
});

export const codeMapTool = defineTool({
  name: 'code_map',
  title: 'Code map',
  description:
    'Map the project (folders, languages, key files) or search the code. Search before writing new code: reuse what exists.',
  input: z.object({
    query: z.string().max(200).optional().describe('Text to find; omit for the map'),
    regex: z.boolean().optional(),
    path: z.string().optional(),
    max_results: z.number().int().min(1).max(200).optional(),
  }),
  output,
  readOnly: true,
  async run(args, { root }) {
    const dir = resolveInside(root, args.path ?? '.');
    if (!isDirectory(dir))
      throw VibeError.of('path_not_found', 'pathMissing', 'pathMissingFix', {
        path: args.path ?? '.',
      });
    const files = await projectFiles(root, dir);

    if (!args.query) {
      const folders = new Map<string, number>();
      const langs = new Map<string, number>();
      for (const f of files) {
        const parts = f.split('/');
        const key =
          parts.length > 2
            ? `${parts[0]}/${parts[1]}/`
            : parts.length === 2
              ? `${parts[0]}/`
              : './';
        folders.set(key, (folders.get(key) ?? 0) + 1);
        const ext = extname(f).slice(1).toLowerCase() || '(none)';
        langs.set(ext, (langs.get(ext) ?? 0) + 1);
      }
      const top = (m: Map<string, number>, n: number) =>
        [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
      return {
        mode: 'map' as const,
        files: files.length,
        folders: top(folders, 25).map(([k, v]) => `${k} ${v}`),
        languages: top(langs, 12).map(([k, v]) => `${k} ${v}`),
        key_files: files.filter((f) => KEY_FILE.test(f)).slice(0, 30),
        truncated: folders.size > 25,
        next_step: pick(
          'Прежде чем писать новый код, найдите похожий: code_map с query.',
          'Before writing new code, look for similar code: code_map with query.',
        ),
      };
    }

    const max = args.max_results ?? 50;
    const matches: z.infer<typeof match>[] = [];
    let truncated = false;
    const rg = await run(
      'rg',
      [
        '--line-number',
        '--no-heading',
        '--color',
        'never',
        '--max-columns',
        '300',
        '--max-count',
        '20',
        '--smart-case',
        ...(args.regex ? [] : ['--fixed-strings']),
        '-e',
        args.query,
        '--',
        '.',
      ],
      { cwd: dir, timeoutMs: 30_000 },
    );
    if (!rg.notFound && (rg.exitCode === 0 || rg.exitCode === 1)) {
      for (const line of rg.stdout.split('\n')) {
        const m = /^(.+?):(\d+):(.*)$/.exec(line);
        if (!m) continue;
        if (matches.length >= max) {
          truncated = true;
          break;
        }
        matches.push({
          file: toPosix(relative(root, join(dir, m[1]!))),
          line: Number(m[2]),
          text: m[3]!.trim().slice(0, 300),
        });
      }
    } else {
      let re: RegExp;
      try {
        re = args.regex
          ? new RegExp(args.query, /[A-Z]/.test(args.query) ? '' : 'i')
          : new RegExp(
              args.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
              /[A-Z]/.test(args.query) ? '' : 'i',
            );
      } catch {
        throw new VibeError(
          'bad_regex',
          pick('Регулярное выражение с ошибкой.', 'The regular expression is invalid.'),
          pick('Исправьте его или уберите regex=true.', 'Fix it, or drop regex=true.'),
        );
      }
      const started = Date.now();
      outer: for (const f of files) {
        if (Date.now() - started > 15_000) {
          truncated = true;
          break;
        }
        let text: string;
        try {
          text = readFileSync(resolveInside(root, f), 'utf8');
        } catch {
          continue;
        }
        if (text.includes('\u0000') || text.length > 1024 * 1024) continue;
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (lines[i]!.length > 2000 || !re.test(lines[i]!)) continue;
          if (matches.length >= max) {
            truncated = true;
            break outer;
          }
          matches.push({ file: f, line: i + 1, text: lines[i]!.trim().slice(0, 300) });
        }
      }
    }
    return {
      mode: 'search' as const,
      files: files.length,
      matches,
      truncated,
      next_step: matches.length
        ? pick(
            'Сначала прочитайте найденное и переиспользуйте его, а не пишите заново.',
            'Read what was found first and reuse it instead of writing it again.',
          )
        : pick(
            'Ничего не найдено — значит, можно писать новый код. Проверьте и другие слова.',
            'Nothing found, so new code is fine. Try other words too.',
          ),
    };
  },
  summarize: (o) =>
    (o.mode === 'map'
      ? `${o.files} files. ${o.folders?.slice(0, 5).join(', ')}`
      : `${o.matches?.length ?? 0} match(es).`) + ` ${o.next_step}`,
});
