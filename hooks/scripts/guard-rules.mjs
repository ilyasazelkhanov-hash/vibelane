// GENERATED from packages/server/src/hooks/guard-rules.ts by vibelane. Do not edit.
// Pure module (Node built-ins only): decides what the agent hooks block.
import { isAbsolute, relative, resolve } from 'node:path';
import { homedir } from 'node:os';
const ALLOW = { block: false };
const SECRET_FILE = /(^|[\\/])(\.env(\.[\w.-]+)?|id_(rsa|ed25519|ecdsa|dsa)|[^\\/]+\.(pem|key|p12|pfx))$/i;
const SAFE_ENV = /\.env\.(example|sample|template|dist|defaults)$/i;
const SSH_DIR = /(^|[\\/])\.ssh([\\/]|$)|~[\\/]\.ssh/;
/** Reading a secrets file or anything in ~/.ssh. */
export function checkRead(filePath) {
    const p = filePath.trim();
    if (SSH_DIR.test(p))
        return { block: true, reason: 'ssh' };
    if (SECRET_FILE.test(p) && !SAFE_ENV.test(p))
        return { block: true, reason: 'secret_file' };
    return ALLOW;
}
const READ_VERBS = /(?:^|[\s;&|(])(cat|type|less|more|head|tail|bat|nl|strings|xxd|od|base64|grep|rg|sed|awk|source|get-content|gc|select-string|copy|cp|scp|curl)\s/i;
const ENV_TOKEN = /(?:^|[\s"'=/\\])\.env(?:\.(?!example\b|sample\b|template\b|dist\b|defaults\b)[\w.-]+)?(?=$|[\s"';|&)])/i;
const DOWNLOADER = /\b(curl|wget|iwr|invoke-webrequest)\b/i;
const SHELL_START = /^\s*(sh|bash|zsh|iex|invoke-expression|python3?|node)\b/i;
function tokens(cmd) {
    return cmd.match(/"[^"]*"|'[^']*'|\S+/g)?.map((t) => t.replace(/^["']|["']$/g, '')) ?? [];
}
function outside(projectDir, target) {
    if (target === '/' ||
        target === '~' ||
        target.startsWith('~/') ||
        target === '*' ||
        /^[A-Za-z]:[\\/]?$/.test(target))
        return true;
    if (/^\$(HOME|USERPROFILE)|%USERPROFILE%/i.test(target))
        return true;
    const abs = resolve(projectDir, target);
    const rel = relative(projectDir, abs);
    return rel === '' || rel.startsWith('..') || isAbsolute(rel) || abs === homedir();
}
/** A shell command the agent wants to run. */
export function checkCommand(command, projectDir) {
    const cmd = command.replace(/\s+/g, ' ');
    if (SSH_DIR.test(cmd))
        return { block: true, reason: 'ssh' };
    if (READ_VERBS.test(cmd) && ENV_TOKEN.test(cmd))
        return { block: true, reason: 'secret_file' };
    for (const part of cmd.split(/&&|\|\||;|\|/)) {
        const t = tokens(part.trim());
        const [first, second] = t;
        // git push --force / -f (but --force-with-lease is allowed)
        if (first === 'git' &&
            t.includes('push') &&
            t.some((x) => x === '--force' ||
                x === '-f' ||
                /^\+/.test(x) ||
                (/^-[a-z]*f[a-z]*$/.test(x) && x !== '-u'))) {
            return { block: true, reason: 'force_push' };
        }
        // rm -rf outside the project
        if (first === 'rm' && t.some((x) => /^-[a-z]*r/i.test(x) || x === '--recursive')) {
            const targets = t.slice(1).filter((x) => !x.startsWith('-'));
            if (targets.length === 0 || targets.some((x) => outside(projectDir, x)))
                return { block: true, reason: 'rm_outside' };
        }
        if (/^(remove-item|ri|rmdir|rd)$/i.test(first ?? '') &&
            t.some((x) => /^-r(ecurse)?$/i.test(x) || /^\/s$/i.test(x))) {
            const targets = t.slice(1).filter((x) => !x.startsWith('-') && !x.startsWith('/'));
            if (targets.length === 0 || targets.some((x) => outside(projectDir, x)))
                return { block: true, reason: 'rm_outside' };
        }
        // packages from outside the registry
        const installer = (['npm', 'pnpm', 'yarn', 'bun'].includes(first ?? '') &&
            ['install', 'i', 'add'].includes(second ?? '')) ||
            ((first === 'pip' || first === 'pip3' || first === 'uv') && t.includes('install'));
        if (installer &&
            t
                .slice(2)
                .some((x) => /^(https?:|git\+|git:|github:|gitlab:|bitbucket:|file:)|\.(tgz|tar\.gz|whl)$/i.test(x))) {
            return { block: true, reason: 'non_registry' };
        }
    }
    // curl ... | sh (checked piece by piece: one regex over the whole command is quadratic)
    const pipes = cmd.split('|');
    if (pipes.some((part, i) => i > 0 && SHELL_START.test(part) && DOWNLOADER.test(pipes[i - 1]))) {
        return { block: true, reason: 'pipe_to_shell' };
    }
    return ALLOW;
}
export const REASONS = {
    secret_file: {
        ru: 'vibelane: чтение файлов с секретами (.env, ключи) запрещено. Нужны имена переменных — смотрите .env.example.',
        en: 'vibelane: reading secret files (.env, keys) is blocked. For variable names, look at .env.example.',
    },
    ssh: { ru: 'vibelane: доступ к ~/.ssh запрещён.', en: 'vibelane: access to ~/.ssh is blocked.' },
    force_push: {
        ru: 'vibelane: git push --force запрещён — он стирает чужую работу. Используйте обычный push или --force-with-lease после согласия человека.',
        en: 'vibelane: git push --force is blocked because it erases work. Use a normal push, or --force-with-lease after the person agrees.',
    },
    rm_outside: {
        ru: 'vibelane: рекурсивное удаление за пределами папки проекта запрещено.',
        en: 'vibelane: recursive delete outside the project folder is blocked.',
    },
    non_registry: {
        ru: 'vibelane: пакеты ставятся только из официального реестра (npm, PyPI), не по ссылке и не из файла.',
        en: 'vibelane: install packages only from the official registry (npm, PyPI), not from a link or a file.',
    },
    pipe_to_shell: {
        ru: 'vibelane: запуск скрипта из интернета напрямую (curl | sh) запрещён. Скачайте файл, покажите человеку, потом запускайте.',
        en: 'vibelane: running a script straight from the internet (curl | sh) is blocked. Download it, show it to the person, then run it.',
    },
};
