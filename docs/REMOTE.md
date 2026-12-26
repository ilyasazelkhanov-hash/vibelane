# Удалённый vibelane на Cloudflare Workers (режим 2)

Режим 2 — бесплатный удалённый MCP-сервер с лёгкими инструментами: `start`, `spec_check` (проверка текста SPEC.md), `plan_tasks` (черновик TASKS.md из спецификации) и `docs_lookup` (свежая документация библиотеки). Файлов проекта он не видит и программ не запускает: проверки, сканирование и выкладка остаются в локальном наборе ([README](../README.md)).

Вход: приложение (Claude, ChatGPT, Codex, Cursor) открывает страницу согласия, человек входит через GitHub. Пускают только логины из списка разрешённых. Список хранится в KV, а не в коде, поэтому меняется без новой выкладки. Токен GitHub нужен один раз, чтобы узнать логин, и не сохраняется.

Всё работает на бесплатном тарифе Workers. Карта не нужна.

## Что нужно

- аккаунт Cloudflare (бесплатный);
- аккаунт GitHub, чтобы создать OAuth-приложение;
- Node.js 22+.

## Шаги

1. Соберите проект: `npm ci && npm run build`. Сервер на Workers берёт готовые модули проверки спецификации из `packages/server/dist`.
2. Войдите в Cloudflare: `cd packages/worker && npx wrangler@4.176.1 login`.
3. Создайте два хранилища KV и впишите их `id` в `packages/worker/wrangler.jsonc` вместо `REPLACE_WITH_...`:
   ```
   npx wrangler@4.176.1 kv namespace create OAUTH_KV
   npx wrangler@4.176.1 kv namespace create ACCESS_KV
   ```
4. Выложите сервер один раз, чтобы узнать адрес вида `https://vibelane.<ваше-имя>.workers.dev`: `npx wrangler@4.176.1 deploy`.
5. Создайте OAuth-приложение GitHub: <https://github.com/settings/developers> → New OAuth App.
   - Homepage URL: адрес из шага 4.
   - Authorization callback URL: тот же адрес плюс `/callback`.
6. Передайте Cloudflare ключи приложения. Каждая команда спросит значение. Не вставляйте ключи в чат и не храните их в файлах репозитория:
   ```
   npx wrangler@4.176.1 secret put GITHUB_CLIENT_ID
   npx wrangler@4.176.1 secret put GITHUB_CLIENT_SECRET
   ```
7. Разрешите вход нужным людям (логин GitHub, по одному ключу на человека):
   ```
   npx wrangler@4.176.1 kv key put --binding ACCESS_KV --remote github:<логин> 1
   ```
   Чтобы закрыть доступ: `npx wrangler@4.176.1 kv key delete --binding ACCESS_KV --remote github:<логин>`. Закрытие действует со следующего запроса.
8. Добавьте адрес `https://vibelane.<ваше-имя>.workers.dev/mcp` в приложение как удалённый MCP-сервер.

Проверка сборки без выкладки: `npm run check-bundle -w packages/worker`.

## Ограничения

- Бесплатный тариф даёт 10 мс процессорного времени на запрос. Инструменты режима 2 лёгкие, но на настоящем Cloudflare это не измерялось. Ожидание сети и KV в лимит не входит. Если запрос упрётся в лимит, Cloudflare вернёт ошибку 1102. Подробности в `docs/PLATFORM-FACTS.md`.
- Запросы `docs_lookup` и чтение документов клиентов (CIMD) не доходят до внутренних адресов: Cloudflare блокирует частные и локальные адреса у всех Workers. Флаг `global_fetch_strictly_public` нужен библиотеке OAuth для CIMD.

---

# Remote vibelane on Cloudflare Workers (mode 2)

Mode 2 is a free remote MCP server with light tools only: `start`, `spec_check` (reviews SPEC.md text), `plan_tasks` (drafts TASKS.md from the spec) and `docs_lookup` (fresh library docs). It never sees project files and runs no programs. Checks, scans and deploys stay in the local kit ([README](../README.md)).

Sign-in: the app opens a consent page, then the person signs in with GitHub. Only logins on the allow list get in. The list lives in KV, not in code, so it changes without a redeploy. The GitHub token is used once to read the login and is not stored. Everything runs on the Workers Free plan, and no card is needed.

Steps: the same as above.

1. `npm ci && npm run build`.
2. `npx wrangler@4.176.1 login` (in `packages/worker`).
3. Create the `OAUTH_KV` and `ACCESS_KV` namespaces and put their ids in `wrangler.jsonc`.
4. Run `npx wrangler@4.176.1 deploy` to learn the workers.dev address.
5. Create a GitHub OAuth App. Its callback is `<address>/callback`.
6. Run `wrangler secret put GITHUB_CLIENT_ID` and `wrangler secret put GITHUB_CLIENT_SECRET`. Never put keys in chat or in the repo.
7. Allow people with `kv key put --binding ACCESS_KV --remote github:<login> 1`, and remove them with `kv key delete`.
8. Add `<address>/mcp` to the app as a remote MCP server.

Автор: Ильяс Азелханов. Telegram: [@elazart](https://t.me/elazart), Instagram: @elazart.
