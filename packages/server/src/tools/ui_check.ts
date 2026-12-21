import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as z from 'zod/v4';
import { VibeError } from '../errors.js';
import { pick } from '../i18n.js';
import { JobStore } from '../jobs.js';
import { assertOnline } from '../net.js';
import { record } from '../journal.js';
import { isDirectory, resolveInside, toPosix } from '../paths.js';
import {
  BrowserMissing,
  checkPage,
  findBrowserTools,
  installBrowserTools,
  toolsDir,
} from '../ui/browser.js';
import { serveFolder } from '../ui/static-server.js';
import { defineTool } from '../tool.js';

const output = z.object({
  status: z.enum(['ok', 'issues', 'needs_install', 'failed', 'running']),
  job_id: z.string().optional(),
  url: z.string().optional(),
  http_status: z.number().nullable().optional(),
  title: z.string().optional(),
  console_errors: z.array(z.string()).optional(),
  accessibility: z.array(z.string()).optional().describe('impact rule: problem (count) at element'),
  screenshot: z.string().optional().describe('image file inside the project'),
  next_step: z.string(),
});
type Output = z.infer<typeof output>;

const SITE_DIRS = ['dist', 'build', 'out', 'public', 'site', '_site', 'www'];
const jobs = new JobStore<Output>();

function screenshotFile(root: string): string {
  const dir = join(root, '.vibelane', 'screenshots');
  mkdirSync(dir, { recursive: true });
  if (!existsSync(join(dir, '.gitignore'))) writeFileSync(join(dir, '.gitignore'), '*\n');
  return join(dir, `ui-${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
}

const installHint = () =>
  pick(
    `Для проверки нужен браузер Playwright и axe-core (несколько сотен МБ, папка ${toolsDir()}). Спросите человека, можно ли скачать. Если да — вызовите ui_check с install: true.`,
    `The check needs the Playwright browser and axe-core (a few hundred MB, folder ${toolsDir()}). Ask the person whether to download them. If yes, call ui_check with install: true.`,
  );

export const uiCheckTool = defineTool({
  name: 'ui_check',
  title: 'UI check',
  description:
    'Open a page in a headless browser: console errors, accessibility problems (axe), screenshot. Takes a URL, or serves the built site folder locally.',
  input: z.object({
    url: z.string().optional().describe('http(s) address; default: serve the built folder'),
    folder: z.string().optional(),
    page: z.string().optional().describe('Path on the served site, e.g. /login'),
    mobile: z.boolean().optional(),
    install: z
      .boolean()
      .optional()
      .describe('Only after the person agreed to download the browser'),
    job_id: z.string().optional(),
  }),
  output,
  readOnly: false,
  openWorld: true,
  async run(args, { root }) {
    if (args.job_id) {
      const job = jobs.get(args.job_id);
      if (!job)
        throw VibeError.of('unknown_job', 'unknownJob', 'unknownJobFix', { id: args.job_id });
      return settle(job);
    }
    if (args.url && !/^https?:\/\/[^\s]+$/i.test(args.url))
      throw new VibeError(
        'bad_url',
        pick('Нужен адрес http:// или https://.', 'An http:// or https:// address is needed.'),
        pick('Для локальных файлов укажите folder.', 'For local files pass folder.'),
      );
    let dir: string | undefined;
    if (!args.url) {
      dir = args.folder
        ? resolveInside(root, args.folder)
        : SITE_DIRS.map((d) => join(root, d)).find((d) => existsSync(join(d, 'index.html')));
      if (!dir || !isDirectory(dir))
        throw new VibeError(
          'no_site',
          pick('Не найдена собранная папка сайта.', 'No built site folder was found.'),
          pick(
            'Соберите проект или передайте url запущенного сайта (например http://localhost:5173).',
            'Build the project or pass the url of the running site (for example http://localhost:5173).',
          ),
        );
    }
    return settle(
      jobs.start(async () => {
        let tools = findBrowserTools(root);
        if (!tools || args.install) {
          if (!args.install) return { status: 'needs_install' as const, next_step: installHint() };
          assertOnline();
          const inst = await installBrowserTools();
          tools = findBrowserTools(root);
          if (!inst.ok || !tools)
            return {
              status: 'failed' as const,
              next_step: `${pick('Установка не удалась:', 'Install failed:')}\n${inst.log}`,
            };
        }
        const server = dir ? await serveFolder(dir) : null;
        const url = server
          ? `${server.url}${args.page?.startsWith('/') ? args.page : `/${args.page ?? ''}`}`
          : args.url!;
        const shot = screenshotFile(root);
        const started = Date.now();
        try {
          const r = await checkPage(tools, url, args.mobile ?? false, shot);
          const serious = r.accessibility.filter(
            (a) => a.impact === 'serious' || a.impact === 'critical',
          );
          const bad =
            r.console_errors.length > 0 || serious.length > 0 || (r.http_status ?? 200) >= 400;
          record(root, {
            kind: 'ui_check',
            status: bad ? 'issues' : 'ok',
            duration_ms: Date.now() - started,
          });
          return {
            status: bad ? ('issues' as const) : ('ok' as const),
            url: server ? `${toPosix(relative(root, dir!))}${args.page ?? '/'}` : url,
            http_status: r.http_status,
            title: r.title,
            console_errors: r.console_errors,
            accessibility: r.accessibility.map(
              (a) => `${a.impact} ${a.id}: ${a.help} (${a.nodes}) at ${a.target}`,
            ),
            screenshot: toPosix(relative(root, shot)),
            next_step: bad
              ? pick(
                  'Исправьте ошибки консоли и серьёзные проблемы доступности, затем повторите ui_check. Посмотрите на снимок экрана.',
                  'Fix the console errors and serious accessibility problems, then run ui_check again. Look at the screenshot.',
                )
              : pick(
                  'Страница открывается без ошибок. Посмотрите снимок экрана и покажите его человеку.',
                  'The page opens without errors. Look at the screenshot and show it to the person.',
                ),
          };
        } catch (e) {
          if (e instanceof BrowserMissing)
            return { status: 'needs_install' as const, next_step: installHint() };
          return {
            status: 'failed' as const,
            url,
            next_step: `${pick('Страницу открыть не удалось:', 'Could not open the page:')} ${(e instanceof Error ? e.message : String(e)).slice(0, 400)}`,
          };
        } finally {
          await server?.close();
        }
      }),
    );

    async function settle(job: ReturnType<typeof jobs.start>): Promise<Output> {
      if (await jobs.wait(job, 50_000)) {
        if (job.error) throw job.error;
        return job.result!;
      }
      return {
        status: 'running',
        job_id: job.id,
        next_step: pick(
          `Ещё идёт. Вызовите ui_check с job_id "${job.id}".`,
          `Still running. Call ui_check with job_id "${job.id}".`,
        ),
      };
    }
  },
  summarize: (o) =>
    `${o.status.toUpperCase()}${o.console_errors ? `, console errors: ${o.console_errors.length}` : ''}${o.accessibility ? `, a11y: ${o.accessibility.length}` : ''}. ${o.next_step}`,
});
