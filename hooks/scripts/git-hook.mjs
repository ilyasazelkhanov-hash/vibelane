// GENERATED from packages/server/src/hooks/git-hook.ts by vibelane. Do not edit.
// Git hooks (pre-commit, pre-push) and a whole-repo scan for CI. Pure: Node built-ins and sibling modules only.
// Usage: node git-hook.mjs <pre-commit|pre-push|checks|ci>
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scanText } from './secret-rules.mjs';
const lang = /^(ru|kk)/i.test(process.env.VIBELANE_LANG ?? Intl.DateTimeFormat().resolvedOptions().locale)
    ? 'ru'
    : 'en';
const say = (ru, en) => (lang === 'ru' ? ru : en);
function git(args) {
    return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}
const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|pdf|zip|gz|tgz|7z|woff2?|ttf|otf|mp[34]|mov|webm|wasm|exe|dll|so|dylib|bin|lockb|sqlite|db)$/i;
const LOCKS = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lock|poetry\.lock|uv\.lock|Cargo\.lock)$/;
function scanFiles(files, read) {
    const out = [];
    for (const f of files) {
        if (BINARY.test(f) || LOCKS.test(f))
            continue;
        const text = read(f);
        if (text === null || text.includes('\u0000') || text.length > 1024 * 1024)
            continue;
        out.push(...scanText(text, f).filter((x) => x.severity !== 'low'));
    }
    return out;
}
function report(findings, bypass) {
    if (findings.length === 0)
        return 0;
    console.error(say('vibelane: найдены возможные секреты:', 'vibelane: possible secrets found:'));
    for (const f of findings.slice(0, 30))
        console.error(`  ${f.file}:${f.line}  ${f.title}  ${f.preview}`);
    console.error(say(`Уберите значения в .env (он в .gitignore). Если это ложная тревога: ${bypass}`, `Move the values to .env (git-ignored). If this is a false alarm: ${bypass}`));
    return 1;
}
function runScript(name) {
    if (!existsSync('package.json'))
        return 0;
    let scripts;
    try {
        scripts =
            JSON.parse(readFileSync('package.json', 'utf8'))
                .scripts ?? {};
    }
    catch {
        return 0;
    }
    if (!scripts[name] || /no test specified/.test(scripts[name]))
        return 0;
    console.error(`vibelane: npm run ${name}`);
    const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', name], {
        stdio: 'inherit',
        shell: process.platform === 'win32',
    });
    return r.status ?? 1;
}
export function main(mode) {
    if (mode === 'pre-commit') {
        const staged = git(['diff', '--cached', '--name-only', '--diff-filter=ACM', '-z'])
            .split('\0')
            .filter(Boolean);
        const found = scanFiles(staged, (f) => {
            try {
                return git(['show', `:${f}`]);
            }
            catch {
                return null;
            }
        });
        return report(found, 'git commit --no-verify');
    }
    if (mode === 'pre-push') {
        for (const s of ['lint', 'typecheck']) {
            const code = runScript(s);
            if (code !== 0) {
                console.error(say(`vibelane: проверка «${s}» не прошла — push остановлен.`, `vibelane: "${s}" failed, push stopped.`));
                return code;
            }
        }
        return 0;
    }
    if (mode === 'checks') {
        // Same order as run_checks: lint, type check, tests, build. Missing scripts are skipped.
        for (const s of ['lint', 'typecheck', 'type-check', 'check-types', 'test', 'build']) {
            const code = runScript(s);
            if (code !== 0) {
                console.error(say(`vibelane: проверка «${s}» не прошла.`, `vibelane: "${s}" failed.`));
                return code;
            }
        }
        return 0;
    }
    if (mode === 'ci') {
        const files = git(['ls-files', '-z']).split('\0').filter(Boolean);
        return report(scanFiles(files, (f) => {
            try {
                return readFileSync(join(process.cwd(), f), 'utf8');
            }
            catch {
                return null;
            }
        }), say('исправьте и запустите снова', 'fix it and run again'));
    }
    console.error('usage: git-hook <pre-commit|pre-push|checks|ci>');
    return 0;
}
if (process.argv[1] && /git-hook\.(m?js|ts)$/.test(process.argv[1]))
    process.exit(main(process.argv[2] ?? ''));
