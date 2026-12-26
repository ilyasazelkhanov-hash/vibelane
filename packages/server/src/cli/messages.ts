// Every CLI string, in Russian and English, in one place.
// {self} is the command that runs this copy of vibelane (see self.ts).
import { detectLang, type Lang } from '../i18n.js';
import { selfCommand } from './self.js';

let forced: Lang | undefined;
export function setLang(l: string | true | undefined): void {
  if (l === 'ru' || l === 'en') {
    forced = l;
    process.env.VIBELANE_LANG = l; // tool texts reused by the CLI follow the same language
  }
}
export function getLang(): Lang {
  return forced ?? detectLang();
}

const M = {
  help: {
    en: `vibelane {version}
Usage:
  vibelane                      start the MCP server (your agent does this)
  vibelane setup [--yes]        add guard rails to this project: AGENTS.md, agent hooks, git hooks, CI
  vibelane doctor               check that everything is in place; says what to fix
  vibelane connect <client>     show the config for claude | codex | antigravity | cursor | vscode | all
         [--write] [--scope user|project] [--url https://...]
         [--profile supabase,neon,...] [--project <id>]
  vibelane connect profiles     list integration profiles: what each allows and what works without it
  vibelane scan                 look for secrets and vulnerable packages
  vibelane uninstall [--yes]    remove what setup added
  vibelane serve [--port 8787]  run the team server over HTTPS with sign-in (needs PUBLIC_URL)
  vibelane people add|invite|list|remove|restore|delete "Name"   who may use the team server
Options: --lang ru|en, --dir <project folder>
Offline: set VIBELANE_OFFLINE=1 to turn off every external service; local checks keep working.`,
    ru: `vibelane {version}
Как пользоваться:
  vibelane                      запустить MCP-сервер (это делает ваш агент)
  vibelane setup [--yes]        поставить ограждения в проект: AGENTS.md, хуки агента, git-хуки, CI
  vibelane doctor               проверить, всё ли на месте, и подсказать, что исправить
  vibelane connect <клиент>     показать настройки для claude | codex | antigravity | cursor | vscode | all
         [--write] [--scope user|project] [--url https://...]
         [--profile supabase,neon,...] [--project <id>]
  vibelane connect profiles     список профилей интеграций: что каждый разрешает и что работает без него
  vibelane scan                 найти секреты и уязвимые пакеты
  vibelane uninstall [--yes]    убрать то, что поставил setup
  vibelane serve [--port 8787]  запустить командный сервер со входом (нужен PUBLIC_URL)
  vibelane people add|invite|list|remove|restore|delete "Имя"   кому можно пользоваться командным сервером
Параметры: --lang ru|en, --dir <папка проекта>
Без интернета: VIBELANE_OFFLINE=1 выключает все внешние службы; локальные проверки работают.`,
  },
  unknownCommand: {
    en: 'Unknown command "{cmd}". Run: {self} --help',
    ru: 'Неизвестная команда «{cmd}». Запустите: {self} --help',
  },
  // connect
  connectWhich: {
    en: 'Which agent? Run: {self} connect claude (or codex, antigravity, cursor, vscode, all)',
    ru: 'Для какого агента? Запустите: {self} connect claude (или codex, antigravity, cursor, vscode, all)',
  },
  connectPut: { en: 'Put this into {file}:', ru: 'Добавьте это в {file}:' },
  connectRun: { en: 'Run this command:', ru: 'Выполните команду:' },
  connectOr: {
    en: 'Or let vibelane do it (a backup is kept): {self} connect {client}{args} --write',
    ru: 'Или пусть vibelane сделает это сам (копия старого файла сохранится): {self} connect {client}{args} --write',
  },
  connectNoWrite: {
    en: 'Automatic writing is not available for {client}: its config format is not verified yet. Copy the text above by hand.',
    ru: 'Для {client} автоматическая запись пока недоступна: формат не проверен. Скопируйте текст выше вручную.',
  },
  connectUnverified: {
    en: 'Not verified by vibelane yet: check the {client} docs if it does not work.',
    ru: 'vibelane это ещё не проверял: если не заработает, сверьтесь с документацией {client}.',
  },
  connectWrote: { en: 'Done: {file}', ru: 'Готово: {file}' },
  connectBackup: { en: 'Old version saved as {file}', ru: 'Старая версия сохранена: {file}' },
  connectSame: { en: 'Already set up: {file}', ru: 'Уже настроено: {file}' },
  connectHere: {
    en: 'These settings start vibelane from its folder on this computer. If you move the folder, run the command again; other people need their own copy.',
    ru: 'Эти настройки запускают vibelane из его папки на этом компьютере. Если перенесёте папку, запустите команду снова; другим людям нужна своя копия.',
  },
  connectBroken: {
    en: '{file} is not valid JSON, so I did not touch it. Fix or rename it, then run the command again.',
    ru: 'В {file} ошибка формата JSON, поэтому я его не трогал. Исправьте или переименуйте файл и запустите команду снова.',
  },
  connectRestart: {
    en: 'Restart {client} so it picks up the change.',
    ru: 'Перезапустите {client}, чтобы он увидел изменения.',
  },
  profilesTitle: {
    en: 'Integration profiles. None is needed: vibelane works without any of them.',
    ru: 'Профили интеграций. Ни один не обязателен: vibelane работает и без них.',
  },
  profilesHow: {
    en: 'Add one: {self} connect claude --profile supabase (add --write to save it).',
    ru: 'Подключить: {self} connect claude --profile supabase (с --write — записать в настройки).',
  },
  profileSafety: { en: 'What it may do: {text}', ru: 'Что ему можно: {text}' },
  profileFallback: { en: 'Works without it: {text}', ru: 'Без него тоже работает: {text}' },
  profileSource: { en: 'Source (checked {date}): {url}', ru: 'Источник (проверено {date}): {url}' },
  profileProjectOne: {
    en: '--project works with one profile at a time that supports it (supabase, neon, sentry).',
    ru: '--project работает с одним профилем за раз, который это поддерживает (supabase, neon, sentry).',
  },
  profileSuggest: {
    en: 'Nothing to connect for "{id}": pick one of these and install it yourself:',
    ru: 'Для «{id}» подключать нечего: выберите одно из этого и поставьте сами:',
  },
  profileAuthclaude: {
    en: 'Sign in to {name}: in Claude Code run /mcp and follow the browser steps (or: claude mcp login {name}).',
    ru: 'Вход в {name}: в Claude Code выполните /mcp и войдите в браузере (или: claude mcp login {name}).',
  },
  profileAuthcodex: {
    en: 'Sign in to {name}: codex mcp login {name}',
    ru: 'Вход в {name}: codex mcp login {name}',
  },
  profileAuthantigravity: {
    en: 'Sign in to {name}: in Antigravity open MCP Servers and click Authenticate next to it.',
    ru: 'Вход в {name}: в Antigravity откройте MCP Servers и нажмите Authenticate рядом с ним.',
  },
  profileAuthother: {
    en: 'Sign in to {name}: your editor should open a sign-in page on first use (not verified by vibelane).',
    ru: 'Вход в {name}: редактор должен открыть страницу входа при первом подключении (vibelane это не проверял).',
  },
  profileNoKeys: {
    en: 'No key goes into the chat or into this file: you sign in with the provider in your browser.',
    ru: 'Ключ не нужен ни в чате, ни в этом файле: вход — у поставщика, в браузере.',
  },
  codexTrust: {
    en: 'Codex reads a project config only in a trusted project.',
    ru: 'Codex читает настройки проекта только в доверенном проекте.',
  },
  // setup
  setupPlan: {
    en: 'vibelane setup will change this project ({dir}):',
    ru: 'vibelane setup изменит этот проект ({dir}):',
  },
  create: { en: 'create', ru: 'создать' },
  update: { en: 'update', ru: 'дополнить' },
  skip: { en: 'skip', ru: 'пропустить' },
  setupAsk: { en: 'Apply these changes?', ru: 'Применить эти изменения?' },
  setupNoTty: {
    en: 'Nothing was changed. To apply, run: {self} setup --yes',
    ru: 'Ничего не изменено. Чтобы применить, запустите: {self} setup --yes',
  },
  setupCancelled: { en: 'Cancelled. Nothing was changed.', ru: 'Отменено. Ничего не изменено.' },
  setupDone: {
    en: 'Done. Next: commit these files (git add -A && git commit -m "Add vibelane guard rails"), then restart your agent.',
    ru: 'Готово. Дальше: закоммитьте эти файлы (git add -A && git commit -m "Add vibelane guard rails") и перезапустите агента.',
  },
  setupNoGit: {
    en: 'no git in this folder: run git init first',
    ru: 'в папке нет git: сначала выполните git init',
  },
  setupForeignHook: {
    en: 'a different hook is already there; vibelane did not replace it',
    ru: 'там уже есть другой хук; vibelane его не заменил',
  },
  setupHooksPath: {
    en: 'git uses another hooks folder ({path}), for example husky; add "node .vibelane/hooks/git-hook.mjs {hook}" there yourself',
    ru: 'git берёт хуки из другой папки ({path}), например husky; добавьте туда строку «node .vibelane/hooks/git-hook.mjs {hook}» сами',
  },
  setupBroken: {
    en: '{file} is not valid JSON; fix it and run setup again',
    ru: 'в {file} ошибка JSON; исправьте и запустите setup снова',
  },
  // uninstall
  uninstallNothing: {
    en: 'vibelane setup was not run here: nothing to remove.',
    ru: 'vibelane setup здесь не запускался: убирать нечего.',
  },
  uninstallPlan: {
    en: 'vibelane uninstall will remove from this project:',
    ru: 'vibelane uninstall уберёт из проекта:',
  },
  uninstallAsk: { en: 'Remove?', ru: 'Убрать?' },
  uninstallKept: {
    en: 'kept, because you changed it: {file}',
    ru: 'оставлен, потому что вы его меняли: {file}',
  },
  uninstallDone: {
    en: 'Done. vibelane guard rails are removed.',
    ru: 'Готово. Ограждения vibelane убраны.',
  },
  uninstallNoTty: {
    en: 'Nothing was removed. To remove, run: {self} uninstall --yes',
    ru: 'Ничего не убрано. Чтобы убрать, запустите: {self} uninstall --yes',
  },
  // doctor
  doctorTitle: { en: 'vibelane doctor: {dir}', ru: 'vibelane doctor: {dir}' },
  doctorAllGood: { en: 'Everything is in place.', ru: 'Всё на месте.' },
  doctorProblems: {
    en: '{n} problem(s) to fix, {t} tip(s).',
    ru: 'Нужно исправить: {n}. Советов: {t}.',
  },
  docNode: { en: 'Node.js {v}', ru: 'Node.js {v}' },
  docNodeOld: {
    en: 'Node.js {v} is too old. Install Node.js 22 or newer from nodejs.org.',
    ru: 'Node.js {v} устарел. Установите Node.js 22 или новее с сайта nodejs.org.',
  },
  docGit: { en: 'git is installed', ru: 'git установлен' },
  docGitMissing: {
    en: 'git is not installed. Install it from git-scm.com: it keeps checkpoints of your work.',
    ru: 'git не установлен. Установите его с git-scm.com: он хранит контрольные точки работы.',
  },
  docRepo: { en: 'the project is in git', ru: 'проект под git' },
  docRepoMissing: {
    en: 'the project is not in git yet. Run: git init',
    ru: 'проект ещё не под git. Выполните: git init',
  },
  docEnvTracked: {
    en: '.env is in git: your secrets may be public. Run: git rm --cached .env, add .env to .gitignore, then change the keys.',
    ru: '.env попал в git: секреты могут быть видны всем. Выполните git rm --cached .env, добавьте .env в .gitignore и смените ключи.',
  },
  docEnvIgnored: { en: '.env is ignored by git', ru: '.env исключён из git' },
  docEnvNotIgnored: {
    en: '.gitignore does not list .env. Add a line: .env',
    ru: 'В .gitignore нет .env. Добавьте строку: .env',
  },
  docChecks: { en: 'checks found: {list}', ru: 'найдены проверки: {list}' },
  docNoChecks: {
    en: 'no lint/test/build scripts in package.json. Ask your agent to add at least "test" and "build".',
    ru: 'в package.json нет скриптов lint/test/build. Попросите агента добавить хотя бы «test» и «build».',
  },
  docSetup: { en: 'guard rails installed ({list})', ru: 'ограждения установлены ({list})' },
  docNoSetup: {
    en: 'guard rails are not installed. Run: {self} setup',
    ru: 'ограждения не установлены. Запустите: {self} setup',
  },
  docClient: {
    en: '{client} knows about vibelane ({file})',
    ru: '{client} знает о vibelane ({file})',
  },
  docNoClient: {
    en: 'no agent is connected to vibelane yet. Run: {self} connect claude (or codex, antigravity)',
    ru: 'ни один агент ещё не подключён к vibelane. Запустите: {self} connect claude (или codex, antigravity)',
  },
  docNpxClient: {
    en: '{file} starts vibelane with npx, but there is no vibelane package on npm: whoever takes the name could run their code here. Run: {self} connect {client} --write',
    ru: '{file} запускает vibelane через npx, а пакета vibelane в npm нет: кто займёт это имя, сможет запустить здесь свой код. Выполните: {self} connect {client} --write',
  },
  docRg: {
    en: 'ripgrep is installed (fast code search)',
    ru: 'ripgrep установлен (быстрый поиск по коду)',
  },
  docNoRg: {
    en: 'ripgrep is not installed: code search still works, just slower. Optional: install ripgrep.',
    ru: 'ripgrep не установлен: поиск по коду работает, но медленнее. По желанию установите ripgrep.',
  },
  // scan
  scanTitle: { en: 'vibelane scan: {dir}', ru: 'vibelane scan: {dir}' },
} satisfies Record<string, { en: string; ru: string }>;

export type CliKey = keyof typeof M;

export function m(key: CliKey, vars: Record<string, string | number> = {}): string {
  const all: Record<string, string | number> = { self: selfCommand(), ...vars };
  return M[key][forced ?? detectLang()].replace(/\{(\w+)\}/g, (_, k: string) =>
    String(all[k] ?? `{${k}}`),
  );
}
