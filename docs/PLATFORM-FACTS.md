# Сверка фактов о платформах

Дата проверки всех строк: **20.12.2026**. Источники открывались напрямую (не сниппеты).
Статусы: ✅ подтверждено · ❌ опровергнуто · ❓ не удалось проверить.
Правило проекта: всё, что помечено ❓, делается настраиваемым и не утверждается в README.

## MCP: спецификация и SDK

| Факт | Статус | Источник | Что это значит для нас |
|---|---|---|---|
| Последняя версия — 2026-07-28, предыдущая — 2025-11-25 | ✅ | [changelog 2026-07-28](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/specification/2026-07-28/changelog.mdx) | Сервер понимает обе версии |
| Убраны рукопожатие `initialize` и заголовок `Mcp-Session-Id` | ✅ | там же | Состояние не держим в сессии |
| `server/discover` есть; сервер обязан его реализовать, клиент — может вызывать | ✅ | там же | Реализуем в ядре |
| Каждый результат несёт обязательный `resultType` (`complete` / `input_required`) | ✅ | там же | Обёртка инструментов ставит его сама |
| Подсказки кэша `ttlMs` / `cacheScope` (`public`/`private`) обязательны для discover и списков | ✅ | там же | Добавляем во все списки |
| Детерминированный порядок — **MUST** для всех списков | ❌ | там же | На деле это SHOULD и только для `tools/list`. Всё равно делаем фиксированный порядок |
| Sampling, Roots, Logging объявлены устаревшими; DCR устарел в пользу CIMD | ✅ | там же | Sampling не используем; вход — через CIMD |
| TS SDK v2: пакеты `@modelcontextprotocol/server` и `@modelcontextprotocol/client`, реализует 2026-07-28 | ✅ | [typescript-sdk README](https://raw.githubusercontent.com/modelcontextprotocol/typescript-sdk/main/README.md) | Берём v2 |
| v2 сам обслуживает клиентов 2025-11-25 (двойной режим) | ✅ | [protocol-versions](https://ts.sdk.modelcontextprotocol.io/v2/protocol-versions.html); проверено 21.12.2026 тестом `packages/server/test/server.test.mjs` (SDK 2.6.0): клиент в режиме `legacy` (рукопожатие `initialize`) и в режиме `auto` (2026-07-28) | `serveStdio` обслуживает обе версии, адаптер не нужен |
| v1 (`@modelcontextprotocol/sdk`) получает исправления минимум 6 месяцев после выхода v2 (27.07.2026) | ✅ | там же | Поддержка v1 минимум до ~27.01.2027 |
| Схемы v2 — Standard Schema (Zod v4, Valibot, ArkType); stdio: `@modelcontextprotocol/server/stdio` | ✅ | там же | Zod v4 |
| Минимальная версия Node для v2 — 20 (`engines.node` в 2.6.0) | ✅ | `npm view @modelcontextprotocol/server engines` (21.12.2026) | Держим Node 22+ |
| Расширение Tasks: `io.modelcontextprotocol/tasks` в `capabilities.extensions`; методы `tasks/get`, `tasks/update`, `tasks/cancel`, уведомление `notifications/tasks` | ✅ | [Tasks](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/extensions/tasks/overview.mdx) | Долгие операции через Tasks, резерв — `job_id` |
| В SDK v2 Tasks — экспериментальное расширение `@modelcontextprotocol/server/ext/tasks`; работает только с клиентом, который его объявил, и только на 2026-07-28 | ✅ | [servers/tasks](https://ts.sdk.modelcontextprotocol.io/v2/servers/tasks.html) | Этап 1: `run_checks` отдаёт `job_id` для опроса (работает везде); Tasks — когда хосты его объявят |
| `McpServer` проверяет `structuredContent` по `outputSchema` перед отправкой; ошибки (`isError`) не проверяются | ✅ | [servers/tools](https://ts.sdk.modelcontextprotocol.io/v2/servers/tools) | Обёртка инструментов отдаёт ошибки с `next_step` |
| Подсказки кэша задаются опцией `cacheHints` у `McpServer` (по умолчанию `ttlMs: 0`, `private`) | ✅ | типы SDK 2.6.0 (`ServerOptions.cacheHints`) | Для `tools/list` ставим 1 час, `private` |
| Без `$schema` JSON Schema считается 2020-12 | ✅ | [changelog 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/changelog) (SEP-1613: 2020-12 — диалект по умолчанию) | Убираем `$schema` из схем инструментов: −130 токенов стартового контекста |
| Skills over MCP: статус Final; `skills/list`, `skills/get`, файлы через `resources/read`, схема URI `skill://` | ✅ | [Skills](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/extensions/skills/overview.mdx) | Раздаём навыки и файлами, и через расширение |
| Skills over MCP поддерживают Claude Code и Claude (веб), но не Claude Desktop | ✅ | [client matrix](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/extensions/client-matrix.mdx) | Файлы навыков обязательны |
| Codex и Antigravity в матрице клиентов не значатся | ✅ | там же | Нельзя рассчитывать на расширения у них |
| MCP Registry в статусе preview; npm-пакет подтверждается полем `mcpName` в package.json, оно должно совпадать с именем в `server.json` | ✅ | [registry about](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/registry/about.mdx), [package-types](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/registry/package-types.mdx) | Этап 6 |

## Claude Code

| Факт | Статус | Источник | Что это значит для нас |
|---|---|---|---|
| Манифест `.claude-plugin/plugin.json`; обязательно только `name` (kebab-case); если есть `author`, нужен `author.name` | ✅ | [plugins-reference](https://code.claude.com/docs/en/plugins-reference) | Манифест есть |
| В плагине по умолчанию: `skills/<имя>/SKILL.md`, `agents/`, `hooks/hooks.json`, `.mcp.json`, `bin/` | ✅ | там же | Общая папка `skills/` |
| Каталог `.claude-plugin/marketplace.json`: обязательны `name`, `owner`, `plugins[]` с `name` и `source` | ✅ | [plugin-marketplaces](https://code.claude.com/docs/en/plugin-marketplaces) | Каталог есть |
| Каталог с `"source": "./"` (плагин в корне репозитория) принимается | ✅ | проверено локально: `claude plugin validate .` (Claude Code 2.1.353) — «Validation passed» | Плагин живёт в корне репозитория |
| `claude plugin validate` работает без входа в аккаунт | ✅ | проверено локально через `npx @anthropic-ai/claude-code@2.1.353` | Блокирующий шаг в CI |
| Если корень репозитория = корень плагина, валидатор предупреждает: CLAUDE.md в корне плагина не грузится как контекст | ✅ | вывод того же валидатора | Предупреждение ожидаемое; CI запускает валидатор без `--strict` |
| Для каталога плагинов нужна квадратная иконка PNG 512–2048 px | ✅ | вывод того же валидатора | `.claude-plugin/icon.png` (генерирует `scripts/make-icon.mjs`) |
| `claude plugin marketplace add owner/repo`, `claude plugin install <плагин>@<каталог>`, `claude plugin validate [--strict]` | ✅ | там же | Валидатор в CI |
| Имена на `claude-`, `anthropic-`, `anthropics-`, `cc-plugin-` зарезервированы | ✅ | plugins-reference | Проверяется нашим валидатором |
| Папка `bin/` в плагине блокирует установку в claude.ai и Cowork | ✅ | там же | Не кладём `bin/` в корень плагина |
| Навыки проекта — `.claude/skills/`; `.agents/skills/` не упоминается | ✅ | [skills](https://code.claude.com/docs/en/skills) | Для `setup` нужен генератор-копировщик |
| На claude.ai и в API frontmatter навыка — только `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`, иначе жёсткая ошибка | ✅ | там же | Проверяется нашим валидатором |
| Agent Skills: `name` 1–64 символа, `a-z0-9-`, без `--` и дефиса по краям, совпадает с папкой; `description` 1–1024; `compatibility` до 500 | ✅ | [agentskills.io](https://agentskills.io/specification) | Проверяется нашим валидатором |
| AGENTS.md читается (с v2.1.277), только если нет CLAUDE.md; `@AGENTS.md` в CLAUDE.md работает | ✅ | [memory](https://code.claude.com/docs/en/memory) | CLAUDE.md = одна строка `@AGENTS.md` |
| `.mcp.json`: stdio — `command`/`args`/`env`; удалённый — `"type": "http"` + `url` (без `type` — ошибка) | ✅ | [mcp](https://code.claude.com/docs/en/mcp) | Генератор `connect` |
| Ответ инструмента по умолчанию до 25 000 токенов (`MAX_MCP_OUTPUT_TOKENS`) | ✅ | там же (по выжимке страницы) | Целимся в ~6 000 |
| Полное имя инструмента до 128 символов | ✅ | там же | Имена ≤ 40 |
| Tool search включён по умолчанию | ✅ | там же | Бюджет контекста всё равно держим для других хостов |
| Инструкции сервера / описания — до 4 096 символов | ❓ | не найдено на прочитанной части | Держим инструкции < 2 000 символов |
| Совет менять `npx` на бинарник при старте > 3 с | ❓ | не найдено | Цель «старт < 3 с» оставляем как свою |
| Хуки: PreToolUse, PostToolUse, Stop, SessionStart и ещё ~30 событий; код 2 у Stop не даёт агенту остановиться; в плагине `hooks/hooks.json` с ключом `hooks`; `${CLAUDE_PLUGIN_ROOT}` | ✅ | [hooks](https://code.claude.com/docs/en/hooks) | Этап 2 |

## OpenAI Codex

Документация переехала: `developers.openai.com/codex/...` отвечает 308 на `learn.chatgpt.com/docs/...`.

| Факт | Статус | Источник | Что это значит для нас |
|---|---|---|---|
| Переносимый манифест — корневой `plugin.json` по схеме Agent Plugins 1.0.0; `.codex-plugin/plugin.json` — «запасной» для совместимости | ✅ | [plugins/build](https://developers.openai.com/codex/plugins/build/) | Держим оба файла |
| Схема Agent Plugins 1.0.0 требует `$schema` и `name`, лишние поля запрещены | ✅ | [schema](https://agent-plugins.org/schemas/1.0.0/plugin.schema.json) (копия в `schemas/`) | Проверяем схемой в CI |
| Навыки плагина — `skills/<имя>/SKILL.md`; MCP — `mcp.json` с `type: "streamable-http"` + `url`; хуки — `hooks/hooks.json` с `${PLUGIN_ROOT}` | ✅ | там же | Общая папка `skills/` подходит |
| Каталог `.agents/plugins/marketplace.json`; у записи обязательны `source` (`{"source":"local","path":"./…"}`), `policy.installation`, `policy.authentication`, `category` | ✅ | там же | Каталог есть |
| `codex plugin marketplace add owner/repo` | ✅ | там же | README этапа 6 |
| Команда проверки плагина у Codex | ❓ | не найдена | Проверяем своим валидатором и JSON-схемой |
| `~/.codex/config.toml`: `[mcp_servers.<имя>]`, `command`/`args`/`env` или `url`, `bearer_token_env_var`, `enabled_tools`, `startup_timeout_sec`; проектный `.codex/config.toml` — только для доверенных проектов | ✅ | [mcp](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) | Генератор `connect` |
| AGENTS.md: лимит `project_doc_max_bytes` = 32 KiB | ✅ | [agents-md](https://learn.chatgpt.com/docs/agent-configuration/agents-md) | Тест: AGENTS.md ≤ 32 KiB |
| Навыки проекта — `.agents/skills/`, пользователя — `~/.agents/skills/` | ✅ | [skills](https://learn.chatgpt.com/docs/build-skills) | Генератор-копировщик |
| Хуки: `.codex/hooks.json` (доверенный проект), `~/.codex/hooks.json`; события как у Claude, Stop может продолжить работу | ✅ | [hooks](https://learn.chatgpt.com/docs/hooks) | Этап 2 |
| Имя MCP-инструмента до 64 символов | ❓ | не найдено | Имена ≤ 40 — с запасом |
| Поддержка спецификации 2026-07-28 | ❓ | не найдено | Двойной режим обязателен |

## Google Antigravity

| Факт | Статус | Источник | Что это значит для нас |
|---|---|---|---|
| Манифест — `plugin.json` в корне или `.antigravity-plugin/plugin.json` (приоритетнее); обязательно только `name`, лишние поля запрещены | ✅ | [build-plugins](https://antigravity.google/docs/build-plugins.md), [схема](https://antigravity.google/schemas/v1/plugin.json) (копия в `schemas/`) | Проверяем схемой в CI |
| В плагине: `skills/`, `mcp_config.json`, `hooks.json` (в корне, не в `hooks/`), `rules/` | ✅ | там же | Хуки и MCP генерируем отдельно под каждую платформу |
| `agy plugin install <github>`, `agy plugin validate --strict`, `agy plugin import claude` | ✅ | [marketplace](https://antigravity.google/docs/marketplace/), build-plugins | Валидатор в CI (необязательный шаг) |
| `agy` ставится скриптом (`install.ps1` / `install.cmd`), npm-пакет не найден | ✅ / ❓ | [install](https://antigravity.google/docs/install/) | В CI — необязательный шаг |
| MCP: `~/.gemini/config/mcp_config.json` и `<проект>/.agents/mcp_config.json`; удалённый адрес — `serverUrl` | ✅ | [mcp](https://antigravity.google/docs/mcp.md) | Генератор `connect` пишет `serverUrl` |
| `url` **не** принимается | ❌ | там же: «url also works»; не поддерживаются `httpUrl`, `sseUrl` | Всё равно пишем `serverUrl` как основной ключ |
| Читает AGENTS.md и GEMINI.md; правила — `.agents/rules/*.md` с обязательным `trigger` | ✅ | [rules](https://antigravity.google/docs/rules.md) | **GEMINI.md не нужен** |
| Навыки — `.agents/skills/`; глобально `~/.gemini/config/skills/` и `~/.agents/skills/` | ✅ | [skills](https://antigravity.google/docs/skills) | Генератор-копировщик |
| Workflows объявлены устаревшими в пользу навыков | ✅ | [workflows-to-skills](https://antigravity.google/docs/migration/workflows-to-skills/) | Только навыки |
| Хуки поддерживаются, в том числе в плагинах: SessionStart, PreToolUse, PostToolUse, PreInvocation, PostInvocation, Stop | ✅ | [hooks](https://antigravity.google/docs/hooks) | Уровень 1 ограждений работает на всех трёх платформах |
| Лимит 100 инструментов на сервер | ❓ | только [сообщение на форуме](https://discuss.ai.google.dev/t/critical-dx-issue-antigravity-ide-hardcoded-mcp-tool-limit-100-configuration-fragmentation-with-gemini-cli/143969), официально не подтверждено | У нас ≤ 12, не важно |
| Gemini отвергает поля рядом с `anyOf` | ❓ | не найдено | Схемы без `anyOf` в корне — с запасом |

## Хуки и подключение (этап 2, проверено 21.12.2026)

Обозначения: ✅ проверено по тексту страницы; ✅* по выжимке страницы (перепроверить перед изменениями); ❓ не найдено.

| Факт | Статус | Источник | Что это значит для нас |
|---|---|---|---|
| Claude: на stdin `session_id`, `cwd`, `hook_event_name`; PreToolUse — `tool_name`, `tool_input` (у Bash — `command`) | ✅ | [hooks](https://code.claude.com/docs/en/hooks) | `agent-hook` читает эти поля |
| Claude: у Write/Edit/Read в `tool_input` поле `file_path` | ✅* | там же | Проверяем путь до чтения |
| Claude: код 2 — PreToolUse блокирует вызов, Stop не даёт остановиться, PostToolUse показывает stderr агенту; при коде 0 stderr Claude не видит | ✅ | там же | Блокируем кодом 2 и текстом в stderr |
| Claude: matcher из букв, цифр, `_`, `|` — точное совпадение по списку (`Edit|Write`) | ✅ | там же | Наши matcher'ы — простые списки |
| Claude: `${CLAUDE_PLUGIN_ROOT}` — папка плагина, `${CLAUDE_PROJECT_DIR}` — корень проекта; `.claude/settings.json` использует тот же ключ `hooks` | ✅ | [hooks](https://code.claude.com/docs/en/hooks), [plugins-reference](https://code.claude.com/docs/en/plugins-reference) | Плагин и `setup` пишут один формат |
| Claude: поле `stop_hook_active` во входе Stop | ❓ | раздел не прочитан | Не используем: защита от петли — свой счётчик (не больше трёх возвратов подряд) |
| Claude на Windows: нужна ли обёртка `cmd /c` для `npx` в `.mcp.json` | ❓ | в [mcp](https://code.claude.com/docs/en/mcp) не найдено | `connect` пишет полный путь к node и к своей копии, без npx |
| Claude API: определение инструмента — `name`, `description`, `input_schema` и необязательные свойства; поля для схемы ответа нет | ✅ | [define-tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools), [tool-reference](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-reference) | `outputSchema` не попадает к модели как часть описания инструмента; бюджет 2 000 считаем по видимой модели части (см. ROADMAP-NOTES §9) |
| Codex: хуки в `hooks/hooks.json` плагина под ключом `hooks`; заданы `PLUGIN_ROOT` и для совместимости `CLAUDE_PLUGIN_ROOT`; новые хуки работают только после того, как человек их просмотрел и доверил | ✅ | [plugins/build](https://developers.openai.com/codex/plugins/build/) | Один файл `hooks/hooks.json` на Claude и Codex |
| Codex: события PreToolUse, PostToolUse, Stop и др.; matcher — регулярное выражение; инструменты `Bash` и `apply_patch` (у обоих текст в `tool_input.command`) | ✅* | [hooks](https://learn.chatgpt.com/docs/hooks) | Файлы из патча берём из строк `*** Add/Update File:` |
| Codex: блок — код 2 и причина в stderr (или JSON `permissionDecision: deny`); у Stop код 2 продолжает работу | ✅* | там же | Тот же `agent-hook`, что для Claude |
| Codex: формат `.codex/hooks.json` совпадает с файлом плагина (ключ `hooks`) | ✅* | там же | `setup` пишет так; при сбое хук не блокирует работу |
| Codex: рабочая папка при запуске хука | ❓ | не найдено | `setup` пишет абсолютный путь к скрипту |
| Antigravity: хуки в `.agents/hooks.json`, `~/.gemini/config/hooks.json` и в корне плагина; верхний уровень — имена групп; у Stop плоский список без matcher | ✅ | [hooks](https://antigravity.google/docs/hooks/) | Группа `vibelane-guard` |
| Antigravity: инструменты `run_command` (`CommandLine`), `read_file`, `write_file`, `edit_file` (`Path`); вход в camelCase (`workspacePaths`, `toolCall` с `name` и `args`) | ✅ | там же | Отдельный разбор входа (`--platform antigravity`) |
| Antigravity: хук всегда выходит с кодом 0 и печатает JSON-решение; у PreToolUse `decision: deny`, у Stop `decision: continue`; ошибки запуска не блокируют (fail open); таймаут по умолчанию 30 с | ✅ | там же | Так и делаем; при битом входе и через 10 с хук сам печатает `deny` |
| Claude Code 2.1.295+: поле `onFailure: "block"` у командного хука запрещает действие, если хук упал или не ответил вовремя; без него PreToolUse пропускает | ✅ 26.12.2026 | [hooks](https://code.claude.com/docs/en/hooks) | Стоит на PreToolUse; на Stop не ставим, чтобы не запереть агента |
| Codex: то же поле `onFailure` есть в коде `HookHandlerConfig` ветки main; в документации не описано, с какой версии работает, неизвестно | ✅* 26.12.2026 | [hooks.rs](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/hooks.rs) | Общий `hooks/hooks.json` не ломается |
| Antigravity: имя поля для текста причины в JSON-решении | ❓ | не найдено | Пишем `reason`; если поле другое, блок сработает, но без пояснения |
| Antigravity: рабочая папка хука плагина | ❓ | пример в документации для хуков проекта — `./scripts/lint.sh` | Путь от корня; проверить вживую |
| Antigravity на Windows: `cmd.exe` не запускает `./script.sh`, нужен `node ./script.js` | ✅ | там же | Все хуки — `node …mjs` |
| VS Code: `code --add-mcp '{"name":…,"type":"stdio","command":…,"args":[…]}'`; свой `mcp.json` с ключом `servers` | ✅* | [mcp-servers](https://code.visualstudio.com/docs/copilot/customization/mcp-servers) | `connect vscode` печатает команду, сам не пишет |
| VS Code: ссылка установки `vscode:mcp/install?…` | ✅ с этапа 6 | см. раздел «Выпуск» ниже | Кнопку убрали 26.12.2026: она запускала `npx` с чужим именем |
| Cursor: формат ссылки установки и `mcp.json` | ❓ | страница документации перенаправляет на другой сайт | `connect cursor` печатает JSON с пометкой «не проверено», сам не пишет |

## Главные выводы для архитектуры

1. Папка `skills/` в корне плагина общая для всех трёх платформ. Её не нужно дублировать внутри плагина.
2. Конфиги MCP и хуков у платформ разные по имени и месту: `.mcp.json` / `mcp.json` / `mcp_config.json`, `hooks/hooks.json` / `hooks.json`. Их генерирует один скрипт из одного источника, вручную их не правят.
3. Для проектов пользователя (команда `setup`) навыки копируются в `.claude/skills/` и `.agents/skills/`: симлинки на Windows ненадёжны.
4. GEMINI.md не создаём: Antigravity читает AGENTS.md.

## Источники документации и уязвимостей (docs_lookup, security_scan)

| Факт | Статус | Источник | Что это значит для нас |
|---|---|---|---|
| llms.txt лежит в корне сайта (`/llms.txt`) или в подпапке (`/docs/llms.txt`) | ✅ | [llmstxt.org](https://llmstxt.org/) | Пробуем `<сайт>/llms.txt`, `<корень>/llms.txt`, `<корень>/docs/llms.txt` |
| `/llms-full.txt` — часть спецификации | ❓ | на llmstxt.org не упомянут | Не используем |
| DeepWiki MCP: `https://mcp.deepwiki.com/mcp` (streamable HTTP), бесплатно и без ключа для публичных репозиториев; инструменты `read_wiki_structure`, `read_wiki_contents`, `ask_wiki_question` | ✅ | [docs.devin.ai](https://docs.devin.ai/work-with-devin/deepwiki-mcp) | Источник №2 |
| Имена аргументов инструментов DeepWiki | ❓ | в документации нет | Читаем из `inputSchema` сервера во время работы; проверено вживую 21.12.2026 |
| GitMCP: `https://gitmcp.io/{owner}/{repo}`, бесплатно; инструменты `fetch_<repo>_documentation`, `search_<repo>_documentation`; лицензия Apache-2.0 | ✅ | [gitmcp.io](https://gitmcp.io/), [README](https://github.com/idosal/git-mcp) | Источник №3 |
| GitMCP отвечает по streamable HTTP (в README показан только SSE) | ✅ | проверено вживую 21.12.2026 (`honojs/hono` → найдено) | Работает через клиент SDK v2; источник отключается через `VIBELANE_DOCS_SOURCES` |
| Context7 REST: `GET /api/v2/libs/search?libraryName=&query=`, `GET /api/v2/context?libraryId=&query=`; ключ в заголовке `Authorization: Bearer` | ✅ | [context7 api-guide](https://context7.com/docs/api-guide) | Только при `CONTEXT7_API_KEY`; ключ никогда не идёт в URL |
| Context7 без ключа и его лимиты | ❓ | документация противоречит сама себе | Без ключа Context7 не вызываем |
| OSV `POST https://api.osv.dev/v1/querybatch`: `{"queries":[{"package":{"name","ecosystem"},"version"}]}`; экосистема Python — `PyPI` (регистр важен); ключ в примерах не нужен | ✅ | [querybatch](https://google.github.io/osv.dev/post-v1-querybatch/) | Проверка закреплённых версий в `requirements.txt` |
| Строка экосистемы npm в OSV | ❓ | на странице нет | Для npm используем `npm audit` |


## Безопасность, проверка интерфейса и публикация (этап 3, проверено 21.12.2026)

| Факт | Статус | Источник | Что это значит для нас |
|---|---|---|---|
| `wrangler pages deploy [DIRECTORY] --project-name <имя> --branch <ветка>` выкладывает папку в Cloudflare Pages; ветка, отличная от основной, даёт адрес предпросмотра | ✅ | [wrangler pages](https://developers.cloudflare.com/workers/wrangler/commands/pages/), [direct upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) | `deploy_preview` по умолчанию ветка `preview`, с `production: true` — `main` |
| Без существующего проекта `pages deploy` спрашивает имя интерактивно; `wrangler pages project create <имя> --production-branch <ветка>` создаёт заранее | ✅ | те же страницы | Сначала `project create` (ошибку «уже существует» пропускаем), потом `deploy`; stdin закрыт |
| Точный текст вывода `pages deploy` с адресом | ❓ | не описан | Адрес ищем по шаблону `https://….pages.dev` в выводе и в файле `WRANGLER_OUTPUT_FILE_PATH` |
| Вход без браузера: переменная `CLOUDFLARE_API_TOKEN` (и `CLOUDFLARE_ACCOUNT_ID`); иначе `wrangler login` (OAuth в браузере) | ✅ | [системные переменные](https://developers.cloudflare.com/workers/wrangler/system-environment-variables/), [общие команды](https://developers.cloudflare.com/workers/wrangler/commands/general/) | В `plan` просим человека один раз выполнить вход в своём терминале; ключ в чат не просим |
| Бесплатный план Pages: 500 сборок в месяц, до 20 000 файлов, файл до 25 МиБ, 100 доменов на проект | ✅ | [limits](https://developers.cloudflare.com/pages/platform/limits/) | `deploy_preview` проверяет число файлов и размер до подтверждения |
| Для новых проектов Cloudflare советует Workers Static Assets вместо Pages | ✅ | direct upload | Pages пока оставляем (одна команда, без конфига); переход — в ROADMAP-NOTES |
| npm `wrangler` 4.176.0, лицензия MIT OR Apache-2.0 | ✅ | [registry](https://registry.npmjs.org/wrangler/latest) | Не зависимость: запускаем `npx --yes wrangler@4` по требованию |
| GitHub Pages: публикация из любой ветки, папка `/` или `/docs`; REST `POST /repos/{owner}/{repo}/pages` с `source: {branch, path}` | ✅ | [publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site), [REST pages](https://docs.github.com/en/rest/pages/pages) | Пушим собранную папку в `gh-pages` обычным коммитом; включаем Pages через `gh api`, если `gh` есть, иначе подсказываем путь в настройках |
| Лимиты GitHub Pages: сайт до 1 ГБ, мягкий лимит 100 ГБ трафика в месяц, 10 сборок в час | ✅ | [limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) | Проверяем размер до подтверждения |
| Сайт Pages виден всем, даже из закрытого репозитория (если тариф позволяет) | ✅ | [about](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages) | Говорим об этом в `plan` |
| Адрес проекта `https://<owner>.github.io/<repo>/` | ✅ | about | Так и считаем адрес |
| Файл `.nojekyll` отключает Jekyll | ✅* | упомянут на странице источника публикации, отдельно не описан | Добавляем `.nojekyll` в коммит (папку человека не трогаем) |
| Supabase Data API: `https://<project_ref>.supabase.co/rest/v1/<таблица>`; новые ключи передаются в заголовке `apikey` | ✅ | [api](https://supabase.com/docs/guides/api), [api keys](https://supabase.com/docs/guides/api/api-keys) | Проба RLS: `GET …/rest/v1/<t>?select=*&limit=1` с публичным ключом |
| Старый ключ `anon` (JWT) в заголовке `Authorization: Bearer` | ❓ | на прочитанных страницах нет | Для ключа вида JWT шлём оба заголовка |
| `GET /rest/v1/` (OpenAPI, список таблиц) принимает только секретный ключ; публичный получает 401 | ✅ | api keys, Known limitations | Таблицы берём из SQL-миграций, а не из API |
| Ключи: `sb_publishable_…` (публичный), `sb_secret_…` (секретный); старые `anon` и `service_role` — JWT, их отключают в начале 2027; секретный ключ в браузере не работает (401) | ✅ | api keys | Правила сканера: `sb_secret_…` и JWT с `role: service_role` — высокий риск; проба отказывается слать секретный ключ |
| Таблица в открытой схеме без RLS доступна на чтение и запись любой роли с правами; с RLS без политик через API ничего не видно | ✅ | [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) | Таблица без RLS блокирует публикацию; RLS без политик — пометка |
| Semgrep CE: `semgrep scan --config p/default --json` работает без аккаунта; `--metrics=off`; коды выхода 0/1/2 | ✅ | [cli reference](https://docs.semgrep.dev/cli-reference), [quickstart](https://docs.semgrep.dev/getting-started/quickstart-ce) | Если `semgrep` установлен — запускаем; иначе только встроенные правила. Отключение: `VIBELANE_SEMGREP=off` |
| Лицензии движка Semgrep CE и правил реестра | ❓ | не проверено | Ни движок, ни правила не встраиваем; только вызываем установленную программу |
| gitleaks: проект «feature complete», дальше только исправления безопасности; `gitleaks dir <путь>`; код выхода 1 и при утечке, и при ошибке; лицензия MIT | ✅ | [README](https://github.com/gitleaks/gitleaks) | В этапе 3 не подключали: встроенные правила плюс скан собранных файлов; решение о gitleaks/преемнике — в ROADMAP-NOTES |
| Имена файлов релиза gitleaks и файла контрольных сумм | ❓ | страница релизов не прочитана | Скачивание с проверкой суммы не реализовано |
| `npx playwright install chromium`; браузеры в `%USERPROFILE%\AppData\Local\ms-playwright` (Windows) или `~/.cache/ms-playwright`; несколько сотен МБ; `PLAYWRIGHT_BROWSERS_PATH` | ✅ | [browsers](https://playwright.dev/docs/browsers) | `ui_check` скачивает только после согласия (`install: true`) в `~/.vibelane/tools` |
| npm `playwright` 1.66.1 (Apache-2.0) требует Chromium ревизии 1260; 1.65.2 — ревизии 1255 | ✅ | registry; `browsers.json` в пакете (проверено вживую) | Закреплена 1.66.1; живой прогон сделан на 1.65.2 с уже скачанным браузером |
| axe-core 4.14.1, MPL-2.0; подключение `axe.min.js` и вызов `axe.run()` | ✅ | [README](https://github.com/dequelabs/axe-core), registry | Подключаем файл без изменений, по требованию (решение владельца 20.12.2026) |

## Профили интеграций и бесплатные службы (этап 4, проверено 21.12.2026)

Цифры бесплатных тарифов собраны в [FREE-SERVICES.md](FREE-SERVICES.md). Здесь только факты, от которых зависит код `connect --profile`.

| Факт | Статус | Источник | Что это значит для нас |
|---|---|---|---|
| Supabase MCP: `https://mcp.supabase.com/mcp`, OAuth (dynamic client registration); `?read_only=true`, `?project_ref=<id>`, `?features=` | ✅ | [supabase mcp](https://supabase.com/docs/guides/getting-started/mcp) | Профиль `supabase` всегда пишет `read_only=true`; `--project` → `project_ref` |
| Supabase CLI даёт локальный MCP `http://localhost:54321/mcp` | ✅ | там же | Указан как резерв |
| Neon MCP: `https://mcp.neon.tech/mcp` (streamable HTTP), OAuth или `Authorization: Bearer`; `?readonly=true` (без подчёркивания), `?projectId=`; SSE-адреса отвечают 410, локальный пакет устарел | ✅ | [neon mcp](https://neon.com/docs/ai/neon-mcp-server) | Профиль `neon` пишет `readonly=true` |
| Sentry MCP: `https://mcp.sentry.dev/mcp`, сужение `/mcp/{org}/{project}`; «All connections use OAuth» | ✅ | [mcp.sentry.dev](https://mcp.sentry.dev/) | `--project org/project` добавляется к пути |
| Режим «только чтение» у Sentry MCP | ❓ | в документации нет | Профиль помечен `read-write`, человек предупреждён |
| PostHog MCP: `https://mcp.posthog.com/mcp`, OAuth; только чтение — `?readonly=true` или заголовок `x-posthog-read-only`; регион по аккаунту | ✅ | [posthog mcp](https://posthog.com/docs/model-context-protocol) | Профиль `posthog` пишет `readonly=true` |
| Stripe MCP: `https://mcp.stripe.com`, OAuth с выбором аккаунтов или песочниц; с 11.01.2027 не принимает полные секретные ключи | ✅ | [stripe mcp](https://docs.stripe.com/mcp) | Профиль просит выбрать только песочницу; ключ не пишем |
| Режим «только чтение» у Stripe MCP | ❓ | в документации нет | Защита — только песочница |
| shadcn MCP: `npx shadcn@latest mcp`, для открытого реестра настройка не нужна | ✅ | [shadcn mcp](https://ui.shadcn.com/docs/mcp) | Профиль `shadcn` — локальная команда |
| Cloudflare: серверы `https://<имя>.mcp.cloudflare.com/mcp`, документация — `https://docs.mcp.cloudflare.com/mcp` | ✅ | [cloudflare mcp servers](https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-for-cloudflare/) | Профиль `cloudflare-docs` со статусом `candidate` |
| Нужен ли вход для сервера документации Cloudflare | ❓ | не сказано | `auth: unknown` |
| Лицензии всех этих серверов | ❓ | на страницах не указаны | Не встраиваем, только пишем адрес |
| Claude Code: вход в удалённый сервер — `/mcp`, далее в браузере; `claude mcp login <имя>` | ✅ | [claude code mcp](https://code.claude.com/docs/en/mcp) | Подсказка после профиля |
| Codex: `codex mcp login <имя>` (OAuth, CIMD, DCR); ключ — через `bearer_token_env_var` | ✅ | [codex mcp](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) (бывший developers.openai.com/codex/mcp) | Подсказка после профиля |
| Antigravity: OAuth 2.0 с PKCE для `serverUrl` автоматически; кнопка Authenticate в MCP Servers | ✅ | [antigravity mcp](https://antigravity.google/docs/mcp.md) | Подсказка после профиля |
| Вход OAuth в Cursor и VS Code | ❓ | не проверялось | Подсказка помечена «не проверено» |
| Vercel Hobby: «only use … for your personal or non-commercial use» | ✅ | [Vercel Terms §4](https://vercel.com/legal/terms) | Vercel не используем для публикации |

## Стенд замеров: opencode (этап 5, проверено 21.12.2026)

| Факт | Статус | Источник | Что делаем |
|---|---|---|---|
| opencode 2.2.0, лицензия MIT, репозиторий anomalyco/opencode | ✅ | `opencode --version`, [github.com/anomalyco/opencode](https://github.com/anomalyco/opencode) | Агент стенда; вызываем как внешнюю программу |
| `opencode run -m <provider/model> --format json --standalone --auto "<текст>"` запускает агента без окна; `--auto` одобряет разрешения, которые не запрещены явно | ✅ | `opencode run --help` (локально) | Так стенд запускает агента |
| Бесплатные модели Zen (`opencode/deepseek-v4.1-flash-free`) отвечают без ключа и без входа, если у запуска свои пустые папки `XDG_*` | ✅ | живой запуск 21.12.2026: ответ «OK», код 0 | Модель стенда по умолчанию |
| DeepSeek V4.1 Flash Free в Zen: данные не хранятся и не идут на обучение; Big Pickle и ещё три бесплатные модели могут использовать данные для обучения | ✅ | [opencode.ai/docs/zen](https://opencode.ai/docs/zen) | Выбрали модель без хранения данных |
| Сессии лежат в SQLite `<XDG_DATA_HOME>/opencode/opencode.db`, таблица `session_message`: у ответов модели есть `cost` и `tokens {input, output, reasoning, cache}` | ✅ | чтение базы через `node:sqlite` | Токены и стоимость берём оттуда |
| PGlite 0.6.4 (`@electric-sql/pglite`), Apache-2.0: Postgres 19 в Node без установки; роли, RLS, `set local role`, расширения pgcrypto и uuid-ossp работают | ✅ 26.12.2026 | `npm view`, прогон скрытых тестов `notes-rls` | Только для стенда (devDependency); в пакет не входит. Supabase работает на другой версии Postgres, роли и `auth` в стенде имитируются |
| MCP в проекте: `opencode.json` → `mcp.servers.<имя> = {type:"local", command:[…], environment:{…}}` | ✅ | [opencode.ai/docs/mcp-servers](https://opencode.ai/docs/mcp-servers) | Так в «руке с набором» подключается vibelane |
| Навыки: `.opencode/skills/<id>/SKILL.md`, также `.claude/skills` и `.agents/skills` | ✅ | [opencode.ai/docs/skills](https://opencode.ai/docs/skills) | Навыки кладём в `.opencode/skills/` |
| Правила: читает `AGENTS.md`; без глобального AGENTS.md читает `~/.claude/CLAUDE.md`, отключается `OPENCODE_DISABLE_CLAUDE_CODE_PROMPT=1` | ✅ | [opencode.ai/docs/rules](https://opencode.ai/docs/rules) | Стенд ставит эту переменную и подменяет домашнюю папку |
| Хуки агента в формате Claude Code или Codex у opencode: в прочитанных разделах документации (config, mcp-servers, skills, rules) их нет; другие механизмы не проверялись | ❓ | не проверялось | Хуки набора в замере не участвуют; это записано в ограничениях стенда |
| Командные инструменты Claude Code, Codex и Gemini без учётной записи не запускаются; на этой машине их нет | ✅ | `where claude codex gemini` (пусто) | Замер на этих агентах не делали |
| opencode берёт папку проекта из переменной `PWD`, если она задана, а не из рабочей папки процесса. Запуск из Git Bash с `cwd` в другой папке открыл проект в той папке, откуда запускали | ✅ | лог opencode (`location services booted directory=…`) в пилотном прогоне 21.12.2026 | Стенд ставит `PWD` в папку прогона и убирает из окружения всё, что указывает на репозиторий |
| opencode 2.2 вызывает MCP-инструменты кодом внутри своего инструмента `execute` (`await tools.vibelane.start()`), а инструменты ищет через `search({namespace})` | ✅ | база сессии пилотного прогона 21.12.2026; в логе `mcp connected server=vibelane tools=12` | Стенд считает вызовы vibelane по коду `execute` |

## Выпуск, удалённый и командный режимы (этап 6, проверено 21.12.2026)

| Факт | Статус | Источник | Что делаем |
|---|---|---|---|
| MCP Registry: `server.json` по схеме `https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json` (новее не нашли: индекс `/schemas/` отвечает 404); `description` до 100 символов; имя `io.github.<владелец>/<имя>` | ✅ | схема скачана в `schemas/server.2025-12-11.schema.json`; [publish docs](https://github.com/modelcontextprotocol/registry/tree/main/docs) | `server.json` в корне, `validate` сверяет его со схемой |
| npm-пакет подтверждается полем `mcpName` в package.json, равным имени в `server.json`; npm публикуется раньше записи в реестре | ✅ | там же | `mcpName` в `packages/server/package.json`; в `release.yml` реестр ждёт, пока npm покажет версию |
| Публикация из GitHub Actions: `permissions: id-token: write`, `mcp-publisher login github-oidc`, `mcp-publisher publish` | ✅ | там же | Без ключей |
| mcp-publisher v1.8.41 (19.12.2026), файл `mcp-publisher_linux_amd64.tar.gz`, суммы в `registry_1.8.41_checksums.txt` | ✅ | [releases](https://github.com/modelcontextprotocol/registry/releases/tag/v1.8.41) | Версия и sha256 закреплены в `release.yml` |
| OCI-пакет: `identifier` вида `ghcr.io/владелец/имя:тег`; владение — метка `io.modelcontextprotocol.server.name` | ✅* | publish docs | *Документация называет это и «annotation», и показывает `LABEL` в Dockerfile; ставим `LABEL` |
| MCPB: `manifest_version` "0.3", обязательны `name`, `version`, `description`, `author.name`, `server {type, entry_point, mcp_config}`; `node_modules` кладутся в архив; CLI `mcpb validate` и `mcpb pack` | ✅ | [MANIFEST.md](https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md), [README](https://github.com/modelcontextprotocol/mcpb) | `mcpb/manifest.json`, `scripts/build-mcpb.mjs`; живая сборка: 3,6 МБ, `validate` проходит |
| npm `@anthropic-ai/mcpb` 2.1.2, MIT | ✅ | registry | Не зависимость: `npx` в сборке |
| VS Code: ссылка `vscode:mcp/install?<encodeURIComponent(JSON {name, command, args})>`, для веба — `https://vscode.dev/redirect?url=<ссылка>` | ✅ | [VS Code MCP](https://code.visualstudio.com/docs/copilot/customization/mcp-servers) (страница от 15.12.2026) | Кнопка в README |
| Cursor: `cursor://anysphere.cursor-deeplink/mcp/install?name=<имя>&config=<base64 JSON>` | ⚠️ частично | cursor.com/docs отвечает 308 на другой сайт; формат взят из копии docs.cursor.com в Context7; в примере JSON обёрнут в имя сервера, внутренний формат не подтверждён | Кнопка с внутренним `{command, args}`; рядом — ручная настройка |
| Docker MCP Catalog: репозиторий `docker/mcp-registry` переведён в архив 16.12.2026, только чтение; обязательная OCI-метка там не описана | ✅ | [github.com/docker/mcp-registry](https://github.com/docker/mcp-registry) | Заявку подать нельзя; образ в GHCR с меткой MCP Registry и OCI-метками |
| Workers Free: 10 мс процессорного времени на запрос; ожидание сети и KV не считается; при превышении — ошибка 1102; размер Worker до 64 МиБ без сжатия | ✅ | [limits](https://developers.cloudflare.com/workers/platform/limits/) | Только лёгкие инструменты; сборка 1 МиБ |
| Cloudflare блокирует исходящие `fetch()` на частные, loopback и link-local адреса у всех Workers; `global_fetch_strictly_public` отправляет запросы как из публичного интернета | ✅ | [compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/) | Флаг включён: его требует библиотека OAuth для CIMD |
| `@cloudflare/workers-oauth-provider` 1.5.0, MIT, ~1,6 млн скачиваний в неделю, выпуск 17.12.2026; KV `OAUTH_KV`; CIMD — `clientIdMetadataDocumentEnabled` и флаг выше; помощники `parseAuthRequest`, `describeConsent`, `beginConsent`, `approveConsent`, `beginUpstream`, `finishUpstream`, `completeAuthorization` | ✅ | README и `docs/` пакета | Режим 2; тесты гоняют настоящую библиотеку в Node |
| `completeAuthorization`: `userId` без двоеточия | ✅ | ошибка библиотеки в тесте: «userId must be a non-empty string without ":"» | `github-<id>` |
| Вход через GitHub: `https://github.com/login/oauth/authorize` с PKCE (`code_challenge`, S256), обмен кода — `POST https://github.com/login/oauth/access_token` с `code_verifier`, логин — `GET https://api.github.com/user` | ✅ | [authorizing OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps): `code_challenge` (S256) и `code_verifier` «strongly recommended» | Так и делаем; в тестах GitHub подменён, живой вход не проверялся |
| wrangler 4.176.1 `deploy --dry-run` собирает Worker без входа: 1027 КиБ, gzip 214 КиБ | ✅ | живой запуск | Смоук-тест в `release.yml` |
| Реальная выкладка Worker, вход через GitHub, публикация в npm, реестр, GHCR | ❓ | нужны аккаунты владельца | Шаги в `docs/REMOTE.md`, `docs/RELEASE.md` |
