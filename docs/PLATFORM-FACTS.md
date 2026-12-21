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

