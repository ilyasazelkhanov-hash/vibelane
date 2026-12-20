import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as z from 'zod/v4';
import { hasProgram } from '../exec.js';
import { git, isGitRepo } from '../git.js';
import { pick } from '../i18n.js';
import {
  detectFrameworks,
  detectPackageManager,
  findCheckScripts,
  readPackageJson,
} from '../project.js';
import { defineTool } from '../tool.js';
import { listCheckpoints } from './checkpoint.js';

const output = z.object({
  project_root: z.string(),
  name: z.string().optional(),
  stack: z.array(z.string()),
  package_manager: z.string().optional(),
  checks_available: z.array(z.string()),
  git: z.object({
    is_repo: z.boolean(),
    uncommitted_files: z.number().optional(),
    checkpoints: z.number(),
  }),
  missing_programs: z.array(z.string()),
  next_step: z.string(),
});

export const startTool = defineTool({
  name: 'start',
  title: 'Start',
  description: 'Call first. Shows the project (stack, checks, git) and the next step.',
  input: z.object({}),
  output,
  readOnly: true,
  async run(_args, { root }) {
    const pkg = readPackageJson(root);
    const languages: string[] = [];
    if (pkg) languages.push(existsSync(join(root, 'tsconfig.json')) ? 'TypeScript' : 'JavaScript');
    if (['pyproject.toml', 'requirements.txt'].some((f) => existsSync(join(root, f))))
      languages.push('Python');
    const pm = pkg ? detectPackageManager(root) : undefined;
    const checks = Object.keys(findCheckScripts(pkg));
    const repo = await isGitRepo(root);
    let uncommitted: number | undefined;
    let checkpoints = 0;
    if (repo) {
      const status = await git(root, ['status', '--porcelain', '--', '.']);
      uncommitted = status.stdout.split('\n').filter(Boolean).length;
      checkpoints = (await listCheckpoints(root)).length;
    }
    const [gitVersion, pmVersion] = await Promise.all([
      hasProgram('git'),
      pm ? hasProgram(pm) : Promise.resolve(null),
    ]);

    let next: string;
    if (!pkg && languages.length === 0) {
      next = pick(
        'Проект пустой. Опишите идею, и агент составит план; затем сохраните контрольную точку (checkpoint).',
        'The project is empty. Describe the idea so the agent can write a plan, then save a checkpoint.',
      );
    } else if (!repo) {
      next = pick(
        'Сохраните первую контрольную точку: checkpoint с action="save" и init_git=true. Так любую ошибку можно будет откатить.',
        'Save a first checkpoint: checkpoint with action="save" and init_git=true, so any mistake can be undone.',
      );
    } else if (checks.length === 0) {
      next = pick(
        'В проекте нет проверок. Попросите агента добавить скрипты lint, test и build, затем вызовите run_checks.',
        'The project has no checks. Ask the agent to add lint, test and build scripts, then call run_checks.',
      );
    } else {
      next = pick(
        'Вызовите run_checks, чтобы узнать, в каком состоянии проект, и security_scan перед публикацией.',
        'Call run_checks to see where the project stands, and security_scan before publishing.',
      );
    }

    return {
      project_root: root,
      name: pkg?.name,
      stack: [...languages, ...detectFrameworks(pkg)],
      package_manager: pm,
      checks_available: checks,
      git: { is_repo: repo, uncommitted_files: uncommitted, checkpoints },
      missing_programs: [gitVersion ? '' : 'git', pm && !pmVersion ? pm : ''].filter(Boolean),
      next_step: next,
    };
  },
  summarize(o) {
    const what = o.stack.join(', ') || pick('пустой проект', 'empty project');
    return `${o.name ?? o.project_root}: ${what}. ${pick('Проверки', 'Checks')}: ${o.checks_available.join(', ') || '—'}. ${o.next_step}`;
  },
});
