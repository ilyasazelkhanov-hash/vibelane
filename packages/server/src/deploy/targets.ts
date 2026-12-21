// Where a site can be published for free: Cloudflare Pages (through wrangler, fetched by npx on
// demand) and GitHub Pages (a gh-pages branch pushed with plain git). Facts and limits:
// docs/PLATFORM-FACTS.md, section "Deploy (stage 3)".
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, hasProgram, type RunResult } from '../exec.js';
import { pick } from '../i18n.js';
import { tail } from '../redact.js';

export interface DeployRequest {
  root: string;
  /** Absolute path of the built site. */
  dir: string;
  /** Same folder, relative to root, with forward slashes. */
  relDir: string;
  name: string;
  production: boolean;
}

export interface DeployResult {
  ok: boolean;
  url?: string;
  log: string;
  note?: string;
}

export interface Target {
  id: 'cloudflare' | 'github_pages';
  /** Limits the folder must fit; checked before asking for confirmation. */
  limits: { maxFiles: number; maxFileBytes: number; maxTotalBytes?: number };
  /** What the person needs before the deploy can work (a sign-in, a remote); null when nothing. */
  prerequisite(req: DeployRequest): Promise<string | null>;
  describe(req: DeployRequest): string;
  deploy(req: DeployRequest): Promise<DeployResult>;
}

const out = (r: RunResult) => `${r.stdout}\n${r.stderr}`;

// ---------- Cloudflare Pages ----------

const WRANGLER = 'wrangler@4';

export const cloudflare: Target = {
  id: 'cloudflare',
  limits: { maxFiles: 20_000, maxFileBytes: 25 * 1024 * 1024 },
  async prerequisite() {
    if (process.env.CLOUDFLARE_API_TOKEN) return null;
    return pick(
      'Нужен вход в Cloudflare: один раз выполните в своём терминале «npx wrangler login» (откроется браузер) или задайте переменную окружения CLOUDFLARE_API_TOKEN. Ключ в чат не вставляйте.',
      'Cloudflare sign-in is needed: run "npx wrangler login" once in your own terminal (a browser opens) or set the CLOUDFLARE_API_TOKEN environment variable. Do not paste the token into the chat.',
    );
  },
  describe(req) {
    const branch = req.production ? 'main' : 'preview';
    return pick(
      `Cloudflare Pages: папка ${req.relDir} → проект «${req.name}», ветка ${branch} (${req.production ? 'основной адрес' : 'адрес предпросмотра'}). Бесплатно: до 500 сборок в месяц, до 20 000 файлов, файл до 25 МиБ.`,
      `Cloudflare Pages: folder ${req.relDir} → project "${req.name}", branch ${branch} (${req.production ? 'main address' : 'preview address'}). Free: up to 500 builds a month, 20,000 files, 25 MiB per file.`,
    );
  },
  async deploy(req) {
    const branch = req.production ? 'main' : 'preview';
    const opts = { cwd: req.root, timeoutMs: 10 * 60_000 };
    const create = await run(
      'npx',
      ['--yes', WRANGLER, 'pages', 'project', 'create', req.name, '--production-branch', 'main'],
      opts,
    );
    const createText = out(create);
    if (create.notFound)
      return {
        ok: false,
        log: pick(
          'Не найден npx (он идёт вместе с Node.js).',
          'npx was not found (it comes with Node.js).',
        ),
      };
    if (create.exitCode !== 0 && !/already exists|8000002/i.test(createText))
      return { ok: false, log: tail(createText) };
    const temp = mkdtempSync(join(tmpdir(), 'vibelane-wrangler-'));
    const outputFile = join(temp, 'output.jsonl');
    try {
      const r = await run(
        'npx',
        [
          '--yes',
          WRANGLER,
          'pages',
          'deploy',
          req.relDir,
          '--project-name',
          req.name,
          '--branch',
          branch,
        ],
        { ...opts, env: { WRANGLER_OUTPUT_FILE_PATH: outputFile } },
      );
      const text = out(r) + (existsSync(outputFile) ? readFileSync(outputFile, 'utf8') : '');
      const urls = text.match(/https:\/\/[a-z0-9.-]+\.pages\.dev[^\s"')]*/gi) ?? [];
      return { ok: r.exitCode === 0 && !r.timedOut, url: urls.at(-1), log: tail(out(r)) };
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  },
};

// ---------- GitHub Pages ----------

export function githubRepo(remoteUrl: string): { owner: string; repo: string } | null {
  const m = /github\.com[:/]([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(
    remoteUrl.trim(),
  );
  return m ? { owner: m[1]!, repo: m[2]! } : null;
}

export function githubPagesUrl(owner: string, repo: string): string {
  const host = `${owner.toLowerCase()}.github.io`;
  return repo.toLowerCase() === host ? `https://${host}/` : `https://${host}/${repo}/`;
}

const PAGES_BRANCH = 'gh-pages';

async function git(cwd: string, args: string[], env?: NodeJS.ProcessEnv, timeoutMs = 60_000) {
  return run('git', args, { cwd, env: { GIT_TERMINAL_PROMPT: '0', ...env }, timeoutMs });
}

export const githubPages: Target = {
  id: 'github_pages',
  limits: { maxFiles: 50_000, maxFileBytes: 100 * 1024 * 1024, maxTotalBytes: 1024 * 1024 * 1024 },
  async prerequisite(req) {
    const r = await git(req.root, ['remote', 'get-url', 'origin']);
    if (r.exitCode === 0 && r.stdout.trim()) return null;
    return pick(
      'У проекта нет удалённого репозитория origin. Создайте репозиторий на GitHub и свяжите его: git remote add origin <адрес>.',
      'The project has no "origin" remote. Create a repository on GitHub and link it: git remote add origin <address>.',
    );
  },
  describe(req) {
    return pick(
      `GitHub Pages: содержимое ${req.relDir} станет новой версией ветки ${PAGES_BRANCH} в origin (обычный push, без перезаписи истории). Сайт виден всем, даже если репозиторий закрытый (если тариф это разрешает). Лимиты: сайт до 1 ГБ, около 100 ГБ трафика в месяц.`,
      `GitHub Pages: the contents of ${req.relDir} become a new version of the ${PAGES_BRANCH} branch on origin (a normal push, no history rewrite). The site is public even if the repository is private (when the plan allows it). Limits: site up to 1 GB, about 100 GB of traffic a month.`,
    );
  },
  async deploy(req) {
    const log: string[] = [];
    const fail = (r: RunResult, what: string): DeployResult => ({
      ok: false,
      log: `${what}\n${tail(out(r))}\n${log.join('\n')}`,
    });
    const gd = await git(req.root, ['rev-parse', '--absolute-git-dir']);
    if (gd.exitCode !== 0) return fail(gd, 'not a git repository');
    const gitDir = gd.stdout.trim();
    const remote = (await git(req.root, ['remote', 'get-url', 'origin'])).stdout.trim();
    const temp = mkdtempSync(join(tmpdir(), 'vibelane-pages-'));
    const env = { GIT_INDEX_FILE: join(temp, 'index') };
    const identity: NodeJS.ProcessEnv = {};
    if (!(await git(req.root, ['config', 'user.email'])).stdout.trim()) {
      identity.GIT_AUTHOR_NAME = identity.GIT_COMMITTER_NAME = 'vibelane';
      identity.GIT_AUTHOR_EMAIL = identity.GIT_COMMITTER_EMAIL =
        'vibelane@users.noreply.github.com';
    }
    try {
      // Stage the built folder into a separate index, so the person's own staging area is untouched.
      const add = await git(
        req.dir,
        ['--git-dir', gitDir, '--work-tree', '.', 'add', '-A', '-f', '.'],
        env,
        120_000,
      );
      if (add.exitCode !== 0) return fail(add, 'git add');
      // Without .nojekyll, GitHub runs Jekyll and drops folders whose names start with "_".
      const empty = join(temp, 'empty');
      writeFileSync(empty, '');
      const blob = await git(req.root, ['hash-object', '-w', empty]);
      await git(
        req.root,
        ['update-index', '--add', '--cacheinfo', `100644,${blob.stdout.trim()},.nojekyll`],
        env,
      );
      const tree = await git(req.root, ['write-tree'], env);
      if (tree.exitCode !== 0) return fail(tree, 'git write-tree');
      const remoteHead = await git(
        req.root,
        ['ls-remote', 'origin', `refs/heads/${PAGES_BRANCH}`],
        undefined,
        120_000,
      );
      if (remoteHead.exitCode !== 0) return fail(remoteHead, 'git ls-remote');
      const parentArgs: string[] = [];
      if (remoteHead.stdout.trim()) {
        const fetch = await git(
          req.root,
          ['fetch', '--no-tags', 'origin', PAGES_BRANCH],
          undefined,
          300_000,
        );
        if (fetch.exitCode !== 0) return fail(fetch, 'git fetch');
        const parent = (await git(req.root, ['rev-parse', 'FETCH_HEAD'])).stdout.trim();
        const parentTree = (await git(req.root, ['rev-parse', `${parent}^{tree}`])).stdout.trim();
        if (parentTree === tree.stdout.trim()) log.push('No changes since the last deploy.');
        parentArgs.push('-p', parent);
      }
      const commit = await git(
        req.root,
        ['commit-tree', tree.stdout.trim(), ...parentArgs, '-m', `Deploy ${req.relDir} (vibelane)`],
        identity,
      );
      if (commit.exitCode !== 0) return fail(commit, 'git commit-tree');
      const push = await git(
        req.root,
        ['push', 'origin', `${commit.stdout.trim()}:refs/heads/${PAGES_BRANCH}`],
        undefined,
        300_000,
      );
      if (push.exitCode !== 0) return fail(push, 'git push');
      log.push(tail(out(push), 5));
      const gh = githubRepo(remote);
      let note: string | undefined;
      if (gh && (await hasProgram('gh'))) {
        const enable = await run(
          'gh',
          [
            'api',
            '-X',
            'POST',
            `repos/${gh.owner}/${gh.repo}/pages`,
            '-f',
            `source[branch]=${PAGES_BRANCH}`,
            '-f',
            'source[path]=/',
          ],
          { cwd: req.root, timeoutMs: 60_000 },
        );
        if (enable.exitCode !== 0 && !/already|409/i.test(out(enable)))
          note = pick(
            `Ветка ${PAGES_BRANCH} отправлена. Включите Pages: Settings → Pages → Deploy from a branch → ${PAGES_BRANCH} / (root).`,
            `Branch ${PAGES_BRANCH} was pushed. Turn Pages on: Settings → Pages → Deploy from a branch → ${PAGES_BRANCH} / (root).`,
          );
      } else {
        note = pick(
          `Если Pages ещё не включены: Settings → Pages → Deploy from a branch → ${PAGES_BRANCH} / (root). Первая публикация занимает до нескольких минут.`,
          `If Pages is not on yet: Settings → Pages → Deploy from a branch → ${PAGES_BRANCH} / (root). The first publish takes up to a few minutes.`,
        );
      }
      return {
        ok: true,
        url: gh ? githubPagesUrl(gh.owner, gh.repo) : undefined,
        log: log.join('\n'),
        note,
      };
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  },
};

export const TARGETS: Record<Target['id'], Target> = { cloudflare, github_pages: githubPages };
