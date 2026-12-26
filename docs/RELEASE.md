# Выпуск / Release

Один файл `.github/workflows/release.yml` на каждый тег `vX.Y.Z` публикует всё по порядку:

1. Docker-образ в GHCR: `ghcr.io/ilyasazelkhanov-hash/vibelane:X.Y.Z` и `:latest`, с меткой `io.modelcontextprotocol.server.name`.
2. npm-пакет `vibelane` с provenance и полем `mcpName`.
3. Запись `server.json` в официальный MCP Registry (`mcp-publisher`, вход через GitHub OIDC, без ключей).
4. GitHub Release с пакетом `vibelane-X.Y.Z.mcpb` для Claude Desktop и npm-архивом. Он не ждёт npm: образ и Release выходят, даже если токена npm ещё нет.

На каждом pull request тот же файл собирает всё и гоняет смоук-тесты, но ничего не публикует.

## Один раз перед первым выпуском (владелец)

1. Создайте на npmjs.com токен типа Automation и положите его в секрет репозитория `NPM_TOKEN`: Settings → Secrets and variables → Actions. В чат ключ не вставляйте.
2. Создайте окружение `release`: Settings → Environments. В нём можно включить ручное подтверждение публикации в npm.
3. После первого выпуска сделайте пакет GHCR публичным: Packages → vibelane → Package settings → Change visibility.

## Каждый выпуск

```
node scripts/set-version.mjs 0.1.0
npm run check
git commit -am "Release 0.1.0"
git tag v0.1.0
git push origin main v0.1.0
```

`set-version.mjs` ставит одну версию в npm-пакет, `server.json`, манифест MCPB и манифесты плагинов. Если тег не совпадает с версией, выпуск остановится и подскажет команду.

## Что не публикуется

- Docker MCP Catalog: репозиторий заявок `docker/mcp-registry` в архиве с 16.12.2026, подать заявку нельзя. Образ в GHCR с OCI-метками готов, если каталог снова откроется.
- Маркетплейсы Claude Code, Codex и Antigravity читают плагин прямо из этого репозитория: публиковать нечего.
- Удалённый сервер на Cloudflare выкладывает владелец своей учётной записью: [REMOTE.md](REMOTE.md).

---

One `release.yml` publishes, on each `vX.Y.Z` tag: the GHCR image, the npm package with provenance, the MCP Registry entry, and a GitHub Release with the MCPB bundle. On pull requests it only builds and smoke-tests. One-time setup: an npm Automation token in the `NPM_TOKEN` repository secret, an environment named `release`, and making the GHCR package public after the first release. Each release: `node scripts/set-version.mjs X.Y.Z`, `npm run check`, commit, tag `vX.Y.Z`, push.

Автор: Ильяс Азелханов. Telegram: [@elazart](https://t.me/elazart), Instagram: @elazart.
