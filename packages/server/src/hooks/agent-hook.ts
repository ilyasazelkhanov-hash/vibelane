// Agent hook for Claude Code, Codex and Antigravity. Pure: Node built-ins and sibling modules only.
// Usage: node agent-hook.mjs <pre|post|stop> [--platform antigravity]
//
// Claude Code and Codex: exit 2 + stderr blocks a tool call (pre) or sends the agent back (stop).
// Antigravity: always exit 0 and print a JSON decision on stdout.
//
// When the hook cannot do its job (broken or empty input, a crash, no answer in time), `pre` refuses
// the action, `post` says that the file was not scanned, and `stop` lets the agent finish.
import { readFileSync, writeSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { checkCommand, checkRead, REASONS } from './guard-rules.js';
import { scanText } from './secret-rules.js';
import { isCodeFile, readState, updateState } from './state.js';

type Lang = 'ru' | 'en';
const lang: Lang = (() => {
  const forced = process.env.VIBELANE_LANG?.toLowerCase();
  if (forced === 'ru' || forced === 'en') return forced;
  return /^(ru|kk)/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'ru' : 'en';
})();
const say = (ru: string, en: string) => (lang === 'ru' ? ru : en);

const MAX_STOP_BLOCKS = 3;
/** Shorter than the 15 s the platforms give this hook: after their limit most of them just carry on. */
const TIME_LIMIT_MS = 10_000;

export interface HookCall {
  event: 'pre' | 'post' | 'stop';
  projectDir: string;
  tool?: string;
  command?: string;
  files: string[];
  readOnly: boolean;
}

/** Turns each platform's input into one shape. */
export function normalize(
  event: HookCall['event'],
  input: Record<string, unknown>,
  antigravity: boolean,
): HookCall {
  const cwd =
    (antigravity ? (input.workspacePaths as string[] | undefined)?.[0] : undefined) ??
    (process.env.CLAUDE_PROJECT_DIR || undefined) ??
    (input.cwd as string | undefined) ??
    process.cwd();
  const call: HookCall = { event, projectDir: cwd, files: [], readOnly: false };
  if (antigravity) {
    const tc = (input.toolCall ?? {}) as { name?: string; args?: Record<string, unknown> };
    call.tool = tc.name;
    const args = tc.args ?? {};
    if (typeof args.CommandLine === 'string') call.command = args.CommandLine;
    if (typeof args.Path === 'string' && args.Path) call.files.push(args.Path);
    call.readOnly = tc.name === 'read_file';
    return call;
  }
  call.tool = input.tool_name as string | undefined;
  const ti = (input.tool_input ?? {}) as Record<string, unknown>;
  if (call.tool === 'apply_patch' && typeof ti.command === 'string') {
    // Codex patches name their files in "*** Add File: path" / "*** Update File: path" lines.
    for (const m of ti.command.matchAll(/^\*\*\* (?:Add|Update) File: (.+)$/gm))
      call.files.push(m[1]!.trim());
  } else if (typeof ti.command === 'string') {
    call.command = ti.command;
  }
  for (const key of ['file_path', 'path', 'notebook_path'])
    if (typeof ti[key] === 'string' && ti[key]) call.files.push(ti[key] as string);
  call.readOnly = call.tool === 'Read' || call.tool === 'Grep' || call.tool === 'Glob';
  return call;
}

export interface HookResult {
  block: boolean;
  message?: string;
}

export function decide(call: HookCall): HookResult {
  if (call.event === 'pre') {
    for (const f of call.files) {
      const v = checkRead(f);
      if (v.block) return { block: true, message: REASONS[v.reason!]![lang] };
    }
    if (call.command) {
      const v = checkCommand(call.command, call.projectDir);
      if (v.block) return { block: true, message: REASONS[v.reason!]![lang] };
    }
    return { block: false };
  }

  if (call.event === 'post') {
    if (call.readOnly || call.files.length === 0) return { block: false };
    const found: string[] = [];
    for (const f of call.files) {
      const abs = isAbsolute(f) ? f : resolve(call.projectDir, f);
      try {
        const hits = scanText(readFileSync(abs, 'utf8'), f).filter((h) => h.severity !== 'low');
        for (const h of hits) found.push(`${f}:${h.line} ${h.title}`);
      } catch {
        // deleted or unreadable
      }
    }
    if (call.files.some(isCodeFile)) {
      updateState(call.projectDir, (s) => ({ ...s, codeChangedAt: Date.now(), stopBlocks: 0 }));
    }
    if (found.length) {
      return {
        block: true,
        message: say(
          `vibelane: похоже, в код попал секрет:\n${found.join('\n')}\nУберите значение в .env (он в .gitignore) и читайте его из переменной окружения.`,
          `vibelane: a secret seems to be in the code:\n${found.join('\n')}\nMove the value to .env (git-ignored) and read it from an environment variable.`,
        ),
      };
    }
    return { block: false };
  }

  // stop
  const s = readState(call.projectDir);
  if (!s.serverSeenAt || !s.codeChangedAt) return { block: false }; // vibelane server not used here, or no code changes
  const checked = s.checks && s.checks.at >= s.codeChangedAt;
  if (checked && s.checks!.status !== 'failed') return { block: false };
  if ((s.stopBlocks ?? 0) >= MAX_STOP_BLOCKS) return { block: false }; // never trap the agent in a loop
  updateState(call.projectDir, (x) => ({ ...x, stopBlocks: (x.stopBlocks ?? 0) + 1 }));
  return {
    block: true,
    message: checked
      ? say(
          'vibelane: последние проверки красные. Исправьте причину и снова вызовите run_checks — или честно скажите человеку, что не получилось и почему.',
          'vibelane: the last checks failed. Fix the cause and call run_checks again, or tell the person plainly what failed and why.',
        )
      : say(
          'vibelane: код менялся, а run_checks после этого не вызывался. Вызовите run_checks и покажите человеку результат.',
          'vibelane: code changed but run_checks was not called afterwards. Call run_checks and show the person the result.',
        ),
  };
}

const SHELL_TOOLS = ['Bash', 'run_command', 'apply_patch'];
const FILE_TOOLS = ['Read', 'Write', 'Edit', 'MultiEdit', 'read_file', 'write_file', 'edit_file'];

/** True when the input names no tool, or a known tool without the field the guard has to look at. */
function cannotCheck(call: HookCall, input: Record<string, unknown>): boolean {
  if (!call.tool) return true;
  if (call.tool === 'apply_patch')
    return typeof (input.tool_input as Record<string, unknown> | null)?.command !== 'string';
  if (SHELL_TOOLS.includes(call.tool)) return !call.command;
  return FILE_TOOLS.includes(call.tool) && call.files.length === 0;
}

/** The answer when the hook could not do its job. */
export function failed(event: HookCall['event']): HookResult {
  if (event === 'stop') return { block: false }; // never trap the agent
  if (event === 'post')
    return {
      block: true,
      message: say(
        'vibelane: хук не смог прочитать данные, поэтому файл не проверен на секреты. Вызовите security_scan.',
        'vibelane: the hook could not read its input, so the file was not scanned for secrets. Call security_scan.',
      ),
    };
  return {
    block: true,
    message: say(
      'vibelane: не удалось проверить это действие, поэтому оно запрещено. Повторите его. Если отказ повторяется, скажите человеку: ограждения vibelane не работают (команда doctor покажет, что исправить).',
      'vibelane: this action could not be checked, so it is blocked. Try it again. If it is refused again, tell the person that the vibelane guard is not working (the doctor command shows what to fix).',
    ),
  };
}

/** Reads one hook call and decides. Anything unreadable ends in `failed`, never in a silent pass. */
export function answer(event: HookCall['event'], raw: string, antigravity: boolean): HookResult {
  try {
    const input = JSON.parse(raw) as Record<string, unknown> | null;
    if (!input || typeof input !== 'object' || Array.isArray(input)) return failed(event);
    const call = normalize(event, input, antigravity);
    if (event !== 'stop' && cannotCheck(call, input)) return failed(event);
    return decide(call);
  } catch {
    return failed(event);
  }
}

function finish(event: HookCall['event'], antigravity: boolean, result: HookResult): never {
  if (antigravity) {
    const decision = result.block
      ? event === 'stop'
        ? 'continue'
        : event === 'pre'
          ? 'deny'
          : 'allow'
      : 'allow';
    writeSync(
      1,
      JSON.stringify(result.message ? { decision, reason: result.message } : { decision }),
    );
    process.exit(0);
  }
  if (result.block) {
    writeSync(2, `${result.message}\n`);
    process.exit(2);
  }
  process.exit(0);
}

async function main(): Promise<void> {
  const event = process.argv[2] as HookCall['event'];
  const antigravity =
    process.argv.includes('--platform') &&
    process.argv[process.argv.indexOf('--platform') + 1] === 'antigravity';
  if (!['pre', 'post', 'stop'].includes(event)) {
    console.error('usage: agent-hook <pre|post|stop> [--platform antigravity]');
    process.exit(0);
  }
  // The variable can only shorten the limit (tests use it).
  const limit = Math.min(
    Number(process.env.VIBELANE_HOOK_TIMEOUT_MS) || TIME_LIMIT_MS,
    TIME_LIMIT_MS,
  );
  setTimeout(() => finish(event, antigravity, failed(event)), limit);
  let raw = '';
  try {
    for await (const chunk of process.stdin) raw += chunk;
  } catch {
    finish(event, antigravity, failed(event));
  }
  finish(event, antigravity, answer(event, raw, antigravity));
}

if (process.argv[1] && /agent-hook\.(m?js|ts)$/.test(process.argv[1])) void main();
