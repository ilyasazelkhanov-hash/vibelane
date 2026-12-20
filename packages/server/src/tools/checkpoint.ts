import { mkdtempSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as z from 'zod/v4';
import { VibeError } from '../errors.js';
import { git, gitOk, isGitRepo } from '../git.js';
import { pick, t } from '../i18n.js';
import { resolveInside } from '../paths.js';
import { defineTool } from '../tool.js';

const REF_PREFIX = 'refs/vibelane/checkpoints/';
const ID_RE = /^[0-9]{8}-[0-9]{6}-[a-z0-9]{4}$/;

const checkpointSchema = z.object({ id: z.string(), created: z.string(), message: z.string() });
type Checkpoint = z.infer<typeof checkpointSchema>;

export async function listCheckpoints(root: string): Promise<Checkpoint[]> {
  const out = await gitOk(root, [
    'for-each-ref',
    '--sort=-refname',
    '--format=%(refname)%09%(creatordate:iso-strict)%09%(subject)',
    REF_PREFIX,
  ]);
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [ref = '', created = '', message = ''] = line.split('\t');
      return { id: ref.slice(REF_PREFIX.length), created, message };
    });
}

function newId(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `${stamp}-${Math.random().toString(36).slice(2, 6).padEnd(4, '0')}`;
}

/** Runs fn with a throw-away git index, so the user's own staging area is never touched. */
async function withTempIndex<T>(fn: (env: Record<string, string>) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'vibelane-idx-'));
  try {
    return await fn({ GIT_INDEX_FILE: join(dir, 'index') });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Snapshots every file in the project folder (respecting .gitignore) without changing branches or staging. */
async function snapshot(
  root: string,
  message: string,
): Promise<{ id: string; tree: string; changed: boolean }> {
  return withTempIndex(async (env) => {
    await gitOk(root, ['add', '-A', '--', '.', ':(exclude,glob)**/node_modules/**'], env);
    const tree = (await gitOk(root, ['write-tree'], env)).trim();
    const latest = (await listCheckpoints(root))[0];
    if (latest) {
      const latestTree = (
        await gitOk(root, ['rev-parse', `${REF_PREFIX}${latest.id}^{tree}`])
      ).trim();
      if (latestTree === tree) return { id: latest.id, tree, changed: false };
    }
    const head = await git(root, ['rev-parse', '--verify', '--quiet', 'HEAD']);
    const parents = head.exitCode === 0 ? ['-p', head.stdout.trim()] : [];
    const commit = (await gitOk(root, ['commit-tree', tree, ...parents, '-m', message])).trim();
    const id = newId();
    await gitOk(root, ['update-ref', `${REF_PREFIX}${id}`, commit]);
    return { id, tree, changed: true };
  });
}

async function restore(
  root: string,
  id: string,
): Promise<{ safety_id: string; files_removed: number }> {
  const target = `${REF_PREFIX}${id}`;
  const exists = await git(root, ['rev-parse', '--verify', '--quiet', `${target}^{commit}`]);
  if (exists.exitCode !== 0)
    throw VibeError.of('unknown_checkpoint', 'unknownCheckpoint', 'unknownCheckpointFix', { id });
  const safety = await snapshot(
    root,
    pick('автосохранение перед откатом', 'auto-save before restore'),
  );
  // Files that exist now but not in the target are deleted (they stay in the safety checkpoint).
  const added = (
    await gitOk(root, [
      'diff',
      '--name-only',
      '--relative',
      '--no-renames',
      '--diff-filter=A',
      `${target}^{tree}`,
      safety.tree,
    ])
  )
    .split('\n')
    .filter(Boolean);
  for (const rel of added) {
    try {
      unlinkSync(resolveInside(root, rel));
    } catch {
      // already gone, or outside the project (never touched)
    }
  }
  await withTempIndex(async (env) => {
    await gitOk(root, ['read-tree', `${target}^{tree}`], env);
    await gitOk(root, ['checkout-index', '-a', '-f'], env);
  });
  return { safety_id: safety.id, files_removed: added.length };
}

const output = z.object({
  action: z.enum(['save', 'list', 'restore']),
  id: z.string().optional(),
  saved: z.boolean().optional(),
  safety_checkpoint: z.string().optional(),
  files_removed: z.number().optional(),
  checkpoints: z.array(checkpointSchema).optional(),
  next_step: z.string(),
});

export const checkpointTool = defineTool({
  name: 'checkpoint',
  title: 'Checkpoint',
  description:
    'Save, list or restore snapshots of project files (git-based, branches untouched). Save before risky changes.',
  input: z.object({
    action: z.enum(['save', 'list', 'restore']),
    message: z.string().max(200).optional(),
    id: z.string().optional(),
    confirm: z.boolean().optional().describe('restore: true only after the person agreed'),
    init_git: z.boolean().optional().describe('save: run git init if needed'),
  }),
  output,
  readOnly: false,
  destructive: true,
  async run(args, { root }) {
    if (!(await isGitRepo(root))) {
      if (args.action === 'save' && args.init_git) await gitOk(root, ['init', '--quiet']);
      else if (args.action === 'list')
        return { action: 'list' as const, checkpoints: [], next_step: t('notGitFix') };
      else throw VibeError.of('not_a_git_repo', 'notGit', 'notGitFix');
    }
    if (args.action === 'list') {
      const checkpoints = (await listCheckpoints(root)).slice(0, 30);
      return {
        action: 'list' as const,
        checkpoints,
        next_step: checkpoints.length
          ? pick(
              'Чтобы вернуться, вызовите checkpoint с action="restore", id и confirm=true (после согласия человека).',
              'To go back, call checkpoint with action="restore", the id and confirm=true (after the person agrees).',
            )
          : pick(
              'Контрольных точек пока нет. Сохраните первую: action="save".',
              'No checkpoints yet. Save the first one: action="save".',
            ),
      };
    }
    if (args.action === 'save') {
      const message = args.message?.trim() || pick('контрольная точка', 'checkpoint');
      const r = await snapshot(root, message);
      return {
        action: 'save' as const,
        id: r.id,
        saved: r.changed,
        next_step: r.changed
          ? pick(
              `Сохранено. Вернуться можно в любой момент: restore с id ${r.id}.`,
              `Saved. You can return any time: restore with id ${r.id}.`,
            )
          : t('nothingToSave'),
      };
    }
    if (!args.id || !ID_RE.test(args.id))
      throw VibeError.of('unknown_checkpoint', 'unknownCheckpoint', 'unknownCheckpointFix', {
        id: args.id ?? '',
      });
    if (args.confirm !== true)
      throw VibeError.of('confirmation_required', 'confirmNeeded', 'confirmNeededFix');
    const r = await restore(root, args.id);
    return {
      action: 'restore' as const,
      id: args.id,
      safety_checkpoint: r.safety_id,
      files_removed: r.files_removed,
      next_step: pick(
        `Файлы возвращены к ${args.id}. Прежнее состояние сохранено как ${r.safety_id}. Запустите run_checks.`,
        `Files are back at ${args.id}. The previous state is saved as ${r.safety_id}. Run run_checks.`,
      ),
    };
  },
  summarize(o) {
    if (o.action === 'list') return `${o.checkpoints?.length ?? 0} checkpoint(s). ${o.next_step}`;
    return o.next_step;
  },
});
