# Бесплатные службы и резервы

Здесь собраны внешние службы, с которыми работает vibelane или которые он советует. По каждой указано: что даёт бесплатный тариф, в чём подвох и что делать без неё.

Все цифры взяты со страниц поставщиков **21.12.2026**. Пометка «не подтверждено» значит, что на странице поставщика этой цифры нет. Тарифы меняются, поэтому перед важным решением откройте ссылку.

**Главное правило.** vibelane не зависит ни от одной из этих служб. Базовый режим требует только Node.js 22+: без ключей, без аккаунтов, без карты. Переменная `VIBELANE_OFFLINE=1` выключает все внешние службы сразу:

- локальные проверки, поиск по коду, проверка RLS по миграциям и контрольные точки продолжают работать;
- `docs_lookup`, проверка пакетов и публикация честно говорят, что пропущены.

Тест `test/offline.test.mjs` проверяет это при каждом прогоне CI.

## Профили интеграций

Профиль добавляет в настройки вашего агента **официальный** MCP-сервер поставщика. vibelane его не проксирует и ключей не видит: вход идёт у поставщика, в браузере, по OAuth.

| Команда | Показывает |
|---|---|
| `vibelane connect profiles` | все профили: что каждый разрешает и что работает без него |
| `vibelane connect claude --profile supabase --project <ref>` | настройки для одного проекта; с `--write` записывает их в файл |

Источник профилей — [`registry/integrations.json`](../registry/integrations.json), его проверяет схема `schemas/registry.schema.json`.

| Профиль | Сервер | Что ему можно | Вход | Резерв без него |
|---|---|---|---|---|
| `supabase` | `https://mcp.supabase.com/mcp?read_only=true` (+ `project_ref`) | только чтение | OAuth в браузере | RLS из миграций (`security_scan`), SQL editor Supabase, локальный `http://localhost:54321/mcp` из Supabase CLI |
| `neon` | `https://mcp.neon.tech/mcp?readonly=true` (+ `projectId`) | только чтение | OAuth | SQL editor в консоли Neon, `psql` |
| `sentry` | `https://mcp.sentry.dev/mcp[/org/project]` | чтение и запись: режима «только чтение» в документации нет | OAuth | ошибки на сайте Sentry; учёт ошибок PostHog |
| `posthog` | `https://mcp.posthog.com/mcp?readonly=true` | только чтение; регион США/ЕС определяется по аккаунту | OAuth | дашборды PostHog в браузере |
| `stripe` | `https://mcp.stripe.com` | при входе выбирать **только песочницу** (sandbox) | OAuth | панель Stripe в песочнице, тестовые карты, `docs_lookup` |
| `shadcn` | `npx shadcn@latest mcp` (на вашем компьютере) | поиск и установка компонентов | не нужен | `npx shadcn@latest add <компонент>` |
| `cloudflare-docs` | `https://docs.mcp.cloudflare.com/mcp` | только документация | не подтверждено | `docs_lookup` по developers.cloudflare.com |
| `compat` | vibelane с `--profiles=compat` | +2 инструмента только для чтения: `skills_list`, `skill_get` | не нужен | клиент читает навыки из папки `skills/` |
| `design` | ничего не ставит | список внешних навыков дизайна | — | свой навык `design` и `ui_check` |

Как войти в каждом клиенте (проверено по документации клиентов 21.12.2026):

- **Claude Code:** команда `/mcp`, дальше вход в браузере. То же делает `claude mcp login <имя>`.
- **Codex:** `codex mcp login <имя>`.
- **Antigravity:** MCP Servers, затем кнопка Authenticate.

Для Cursor и VS Code vibelane это не проверял.

Подвохи профилей:

- **Stripe.** С 11.01.2027 сервер Stripe не принимает секретные ключи с полным доступом. Если нужен ключ, используйте ограниченный ключ агента, только через переменную окружения и никогда в чате.
- **Sentry.** Возможности различаются по тарифам, но работает ли MCP-сервер на бесплатном плане Developer, на его странице не сказано (не подтверждено).
- **Лицензии серверов.** Ни одна страница поставщика лицензию своего сервера не указывает. vibelane их код не встраивает, только пишет адрес в настройки.

## Базы данных

| Служба | Бесплатно | Подвох | Резерв | Источник |
|---|---|---|---|---|
| Supabase Free | 2 активных проекта; 50 000 MAU; база 500 МБ; 5 ГБ исходящего трафика; 1 ГБ файлов | «Free projects are paused after 1 week of inactivity»: через неделю простоя проект засыпает. Нужна ли карта — на странице не сказано | Neon или локальный Postgres; шаблон `templates/notes-supabase` проверяет RLS без сети | [supabase.com/pricing](https://supabase.com/pricing) |
| Neon Free | 100 CU-часов на проект в месяц; 1 ГБ на проект, 20 ГБ на аккаунт (не 0,5 ГБ, как в старых источниках); до 100 проектов; 5 ГБ трафика на проект; карта не нужна | вычисления засыпают через 5 минут простоя, это не отключается; за неактивность проекты не останавливаются; при исчерпании 100 CU-часов или 5 ГБ трафика вычисления приостанавливаются | Supabase или локальный Postgres | [neon.com/pricing](https://neon.com/pricing) |

## Хостинг

| Служба | Бесплатно | Подвох | Резерв | Источник |
|---|---|---|---|---|
| Cloudflare Workers Free | 100 000 запросов в сутки (сброс в полночь UTC); 10 мс CPU на запрос; 128 МБ памяти | сверх лимита — ошибка 1027 | GitHub Pages для статических сайтов | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Cloudflare KV Free | 100 000 чтений и 1 000 записей в сутки; 1 ГБ | в один ключ — не чаще 1 записи в секунду | — | [KV limits](https://developers.cloudflare.com/kv/platform/limits/) |
| Cloudflare Pages Free | 500 сборок в месяц; до 20 000 файлов; файл до 25 МиБ (сверено на этапе 3) | `deploy_preview` проверяет число и размер файлов до подтверждения | GitHub Pages (`deploy_preview target=github_pages`) | [Pages limits](https://developers.cloudflare.com/pages/platform/limits/) |
| GitHub Pages и Actions | стандартные раннеры GitHub бесплатны для публичных репозиториев | лимит минут для публичных репозиториев не указан (не подтверждено); большие раннеры платные | Cloudflare Pages | [Actions billing](https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions) |
| Vercel Hobby | бесплатно: 100 ГБ трафика, 1 млн вызовов функций, 100 деплоев в сутки | «personal or non-commercial use» — только личное некоммерческое использование; сверх лимита докупить нельзя, команду могут приостановить | Cloudflare Pages, GitHub Pages | [Vercel Terms §4](https://vercel.com/legal/terms), [pricing](https://vercel.com/pricing) |

vibelane публикует только на Cloudflare Pages и GitHub Pages. Vercel не используется из-за запрета коммерческого использования на бесплатном тарифе.

## Мониторинг

| Служба | Бесплатно | Подвох | Резерв | Источник |
|---|---|---|---|---|
| PostHog | 1 млн событий аналитики, 5 000 записей сессий, 1 млн запросов флагов, 100 000 исключений в месяц; карта не нужна | 1 проект, данные хранятся 1 год | приложение работает и без аналитики; ошибки видны в консоли и в `ui_check` | [posthog.com/pricing](https://posthog.com/pricing) |
| Sentry Developer | 5 000 ошибок в месяц, один пользователь, бесплатно | история 30 дней; нет доступа к API | PostHog error tracking; `ui_check` ловит ошибки консоли | [sentry.io/pricing](https://sentry.io/pricing/) |

## Документация и веб

| Служба | Бесплатно | Подвох | Как использует vibelane | Источник |
|---|---|---|---|---|
| DeepWiki MCP, GitMCP | без ключа | могут быть недоступны | `docs_lookup`, если не отвечают — следующий источник по порядку | PLATFORM-FACTS (этап 1) |
| Context7 | 1 000 вызовов в месяц на Free | после лимита блокировка, затем 20 бонусных вызовов в день; нужен ли ключ на Free — не подтверждено | `docs_lookup` вызывает его последним и только с `CONTEXT7_API_KEY` в окружении | [context7.com/plans](https://context7.com/plans) |
| Jina Reader | 20 запросов в минуту без ключа; с бесплатным ключом — 100 в минуту и 10 млн токенов | — | не используется | [jina.ai/reader](https://jina.ai/reader/) |
| Tavily | 1 000 кредитов в месяц, карта не нужна | при исчерпании запросы останавливаются до сброса 1-го числа | не используется | [tavily.com/pricing](https://tavily.com/pricing) |
| Brave Search API | бесплатный тариф в прежнем виде убран: теперь $5 бесплатных кредитов в месяц на каждом плане | карту просят «To prevent abuse» | не используется | [brave.com/search/api](https://brave.com/search/api/) |
| OSV API | без ключа | — | проверка пакетов Python в `security_scan`; при сбое остальные проверки идут дальше | PLATFORM-FACTS (этап 1) |

Исходные данные называли бесплатный тариф Brave «отменённым». Это неточно: отдельного бесплатного плана нет, но $5 кредитов в месяц даются.

## Дизайн

| Служба | Бесплатно | Подвох | Решение | Источник |
|---|---|---|---|---|
| Figma MCP | на Starter — «Up to 20 per month» вызовов для мест View/Collab | для практической работы этого мало; Figma может менять лимиты | не используется; навык `design` и `ui_check` работают без Figma | [Figma help](https://help.figma.com/hc/en-us/articles/32132100833559) |
| shadcn MCP | бесплатно, на вашем компьютере, без аккаунта | — | профиль `shadcn` | [ui.shadcn.com/docs/mcp](https://ui.shadcn.com/docs/mcp) |

## Платежи

| Служба | Бесплатно | Подвох | Резерв | Источник |
|---|---|---|---|---|
| Stripe sandbox | песочницы не проводят настоящие деньги: «Sandboxes don't move funds through real banks or card networks»; до 5 песочниц | цены за песочницы на страницах нет, слово «free» не используется (не подтверждено) | тестовые карты в панели Stripe | [test mode](https://docs.stripe.com/test-mode), [sandboxes](https://docs.stripe.com/sandboxes) |

## Лицензии внешних инструментов

| Инструмент | Лицензия | Как используется |
|---|---|---|
| gitleaks | MIT | только как отдельная программа (CLI), не GitHub Action; без неё работают встроенные правила |
| Semgrep CE | не проверено | только если установлен у человека; `VIBELANE_SEMGREP=off` выключает |
| Serena | GPL-3.0 | не встраивать; только как внешняя программа через `uvx` |
| TruffleHog | AGPL | не встраивать |
| axe-core | MPL-2.0 | без изменений, ставится по требованию для `ui_check` (решение владельца 20.12.2026) |

## Что не удалось проверить

- Нужна ли карта для Supabase Free.
- Лимит минут GitHub Actions для публичных репозиториев.
- Бесплатны ли песочницы Stripe: прямо об этом не сказано.
- Нужен ли ключ для Context7 Free.
- Работает ли Sentry MCP на плане Developer.
- Лицензии серверов MCP поставщиков.
- Вход OAuth в Cursor и VS Code.
- Лицензия движка Semgrep CE.

Автор: Ильяс Азелханов. Telegram: [@elazart](https://t.me/elazart), Instagram: @elazart.
