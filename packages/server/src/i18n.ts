// All user-facing strings live here so new languages (for example Kazakh) can be added in one place.
export type Lang = 'ru' | 'en';

export function detectLang(): Lang {
  const forced = process.env.VIBELANE_LANG?.toLowerCase();
  if (forced === 'ru' || forced === 'en') return forced;
  const locale = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase();
  return locale.startsWith('ru') || locale.startsWith('kk') ? 'ru' : 'en';
}

type Msg = { ru: string; en: string };

export const MESSAGES = {
  pathOutside: {
    ru: 'Путь «{path}» ведёт за пределы проекта. Я работаю только внутри папки проекта.',
    en: 'The path "{path}" points outside the project. I only work inside the project folder.',
  },
  pathOutsideFix: {
    ru: 'Укажите путь внутри проекта, например «.» или «app».',
    en: 'Use a path inside the project, for example "." or "app".',
  },
  pathMissing: { ru: 'Папка «{path}» не найдена.', en: 'Folder "{path}" was not found.' },
  pathMissingFix: {
    ru: 'Проверьте имя папки или вызовите start, чтобы увидеть структуру проекта.',
    en: 'Check the folder name, or call start to see the project layout.',
  },
  notGit: {
    ru: 'В этой папке ещё нет git, поэтому контрольные точки негде хранить.',
    en: 'This folder has no git yet, so there is nowhere to keep checkpoints.',
  },
  notGitFix: {
    ru: 'Вызовите checkpoint с action="save" и init_git=true — я создам git-репозиторий в папке проекта.',
    en: 'Call checkpoint with action="save" and init_git=true and I will create a git repository in the project folder.',
  },
  gitMissing: {
    ru: 'Программа git не установлена.',
    en: 'The git program is not installed.',
  },
  gitMissingFix: {
    ru: 'Установите git с https://git-scm.com/downloads и перезапустите агента.',
    en: 'Install git from https://git-scm.com/downloads and restart the agent.',
  },
  gitIdentity: {
    ru: 'Git не знает, от чьего имени сохранять изменения.',
    en: 'Git does not know whose name to save changes under.',
  },
  gitIdentityFix: {
    ru: 'Выполните в терминале: git config --global user.name "Ваше имя" и git config --global user.email "почта" — затем повторите.',
    en: 'Run in a terminal: git config --global user.name "Your Name" and git config --global user.email "you@example.com", then retry.',
  },
  confirmNeeded: {
    ru: 'Откат меняет файлы проекта. Нужно подтверждение человека.',
    en: 'Restoring changes project files. A person must confirm it.',
  },
  confirmNeededFix: {
    ru: 'Спросите человека, затем повторите вызов с confirm=true. Текущее состояние я сохраню перед откатом.',
    en: 'Ask the person, then call again with confirm=true. I will save the current state before restoring.',
  },
  unknownCheckpoint: {
    ru: 'Контрольная точка «{id}» не найдена.',
    en: 'Checkpoint "{id}" was not found.',
  },
  unknownCheckpointFix: {
    ru: 'Вызовите checkpoint с action="list" и возьмите id из списка.',
    en: 'Call checkpoint with action="list" and take an id from the list.',
  },
  nothingToSave: { ru: 'Изменений нет — сохранять нечего.', en: 'No changes — nothing to save.' },
  unknownJob: {
    ru: 'Задача «{id}» не найдена. Возможно, сервер перезапускался.',
    en: 'Job "{id}" was not found. The server may have restarted.',
  },
  unknownJobFix: {
    ru: 'Запустите проверки заново.',
    en: 'Run the checks again.',
  },
  noPackageJson: {
    ru: 'Не нашёл, какие проверки запускать: нет package.json со скриптами lint, typecheck, test или build, и нет pyproject.toml.',
    en: 'I could not find checks to run: no package.json with lint, typecheck, test or build scripts, and no pyproject.toml.',
  },
  noPackageJsonFix: {
    ru: 'Добавьте в package.json скрипты "lint", "test" и "build" — или попросите агента сделать это.',
    en: 'Add "lint", "test" and "build" scripts to package.json, or ask the agent to do it.',
  },
  docsNotFound: {
    ru: 'Не нашёл документацию по «{library}» ни в одном источнике.',
    en: 'No documentation for "{library}" was found in any source.',
  },
  docsNotFoundFix: {
    ru: 'Уточните имя пакета npm или укажите репозиторий GitHub в виде owner/repo.',
    en: 'Use the exact npm package name, or a GitHub repository as owner/repo.',
  },
  offline: {
    ru: 'Включён режим без интернета (VIBELANE_OFFLINE): внешние службы не вызываются.',
    en: 'Offline mode is on (VIBELANE_OFFLINE): external services are not called.',
  },
  offlineFix: {
    ru: 'Работают локальные проверки. Чтобы снова пользоваться сетью, уберите переменную VIBELANE_OFFLINE.',
    en: 'Local checks still work. To use the network again, remove the VIBELANE_OFFLINE variable.',
  },
  badUrl: {
    ru: 'Адрес «{url}» нельзя открыть: разрешены только публичные https-адреса.',
    en: 'The address "{url}" cannot be opened: only public https addresses are allowed.',
  },
  internal: {
    ru: 'Внутренняя ошибка: {detail}',
    en: 'Internal error: {detail}',
  },
  internalFix: {
    ru: 'Повторите вызов. Если ошибка повторяется, сообщите о ней: https://github.com/ilyasazelkhanov-hash/vibelane/issues',
    en: 'Retry. If it happens again, please report it: https://github.com/ilyasazelkhanov-hash/vibelane/issues',
  },
} satisfies Record<string, Msg>;

export type MessageKey = keyof typeof MESSAGES;

export function t(
  key: MessageKey,
  vars: Record<string, string> = {},
  lang: Lang = detectLang(),
): string {
  let text = MESSAGES[key][lang];
  for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, v);
  return text;
}

/** Picks one of two inline strings by language; for short next-step hints built in tools. */
export function pick(ru: string, en: string, lang: Lang = detectLang()): string {
  return lang === 'ru' ? ru : en;
}
