# Архитектура vibelane

## Принцип: сначала навыки

Знания и методология живут в навыках (`skills/*/SKILL.md`): агент видит только имя и описание, а файл читает, когда он нужен. MCP-сервер делает только то, что модель надёжно сама не сделает: запускает проверки и возвращает доказательства, сканирует, выкладывает, ведёт учёт. Сервер ничего не генерирует сам (никакого sampling).

## Один репозиторий — три плагина

| Что | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Манифест | `.claude-plugin/plugin.json` | `plugin.json` (Agent Plugins 1.0.0) + `.codex-plugin/plugin.json` | `.antigravity-plugin/plugin.json` |
| Каталог | `.claude-plugin/marketplace.json` | `.agents/plugins/marketplace.json` | установка по ссылке на GitHub |
| Навыки | `skills/` | `skills/` | `skills/` |
| MCP в плагине | `.mcp.json` | `mcp.json` | `mcp_config.json` (`serverUrl`) |
| Хуки в плагине | `hooks/hooks.json` | `hooks/hooks.json` | `hooks.json` в корне |

Навыки общие. MCP-конфиги и хуки различаются именем, местом и ключами, поэтому с этапа 1–2 их генерирует скрипт из одного источника; руками их не правят. Подробности и источники — в [PLATFORM-FACTS.md](PLATFORM-FACTS.md).

## Проверки в CI

`scripts/validate.mjs` проверяет при каждом пуше на Linux, macOS и Windows (Node 22 и 24):

- корневой `plugin.json` и манифест Antigravity — по официальным JSON-схемам (копии в `schemas/`);
- имена и версии во всех манифестах совпадают, имя kebab-case и без зарезервированных префиксов;
- записи каталогов Claude и Codex заполнены по правилам платформ;
- frontmatter навыков — только шесть разрешённых ключей, имя совпадает с папкой, длины в пределах;
- AGENTS.md не больше 32 KiB и 200 строк; CLAUDE.md — ровно `@AGENTS.md`;
- в корне нет папки `bin/`.

Дополнительно CI запускает настоящие валидаторы. `claude plugin validate .` работает без входа и блокирует сборку при ошибках (без `--strict`: предупреждение про CLAUDE.md в корне неизбежно, пока плагин живёт в корне репозитория). `agy plugin validate` ставится скриптом с antigravity.google и пока не блокирует сборку: его работа в CI ещё не проверена.

## Дальше

Структура пакетов, 12 инструментов ядра, режимы работы (stdio, Cloudflare Workers, VPS) и ограждения описаны в плане проекта и появятся по этапам 1–6.

Автор: Ильяс Азелханов. Telegram: [@elazart](https://t.me/elazart), Instagram: @elazart.
