# vibelane

Бесплатный набор для вайбкодинга: MCP-сервер, навыки и плагины. С ним ИИ-агент в Claude Code, OpenAI Codex и Google Antigravity доводит приложение от идеи до работающего, проверенного и выложенного результата. Подходит и тем, кто не умеет программировать.

> **Статус: все шесть этапов готовы, версия 0.1.0.** Пакет для Claude Desktop (Releases) и Docker-образ (GHCR) выходят с тегом выпуска. Для npm-пакета и записи в MCP Registry нужен токен npm владельца ([docs/RELEASE.md](docs/RELEASE.md)); пока они не опубликованы, команды `npx vibelane` ниже работают только из копии репозитория (`npm ci && npm run build`, затем `node packages/server/dist/bin.js …`).

[English version](README.md)

## Честно о «бесплатно»

Набор и все его инструменты бесплатны (лицензия MIT, без платных функций, телеметрия выключена). **За модели платите своей платформе**: Claude Code нужен платный план или ключ API, у бесплатных Codex и Antigravity жёсткие лимиты. Набор этого не меняет.

## Установка

По одной команде на канал. Все запускают один и тот же сервер: `npx -y vibelane`. Нужен только Node.js 22 или новее: без ключей, аккаунтов и карты.

| Где | Команда или кнопка |
|---|---|
| Claude Code (плагин: сервер, навыки, хуки) | `claude plugin marketplace add ilyasazelkhanov-hash/vibelane`, затем `claude plugin install vibelane@vibelane` |
| OpenAI Codex (плагин) | `codex plugin marketplace add ilyasazelkhanov-hash/vibelane` |
| Google Antigravity (плагин) | `agy plugin install https://github.com/ilyasazelkhanov-hash/vibelane` |
| Любой агент, в вашем проекте | `npx -y vibelane setup` (сначала покажет план и спросит) |
| Claude Desktop | скачайте `vibelane-<версия>.mcpb` в [Releases](https://github.com/ilyasazelkhanov-hash/vibelane/releases) и откройте его |
| VS Code | [Установить в VS Code](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522vibelane%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522vibelane%2522%255D%257D) |
| Cursor | [Установить в Cursor](cursor://anysphere.cursor-deeplink/mcp/install?name=vibelane&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsInZpYmVsYW5lIl19) (формат ссылки подтверждён частично; если не сработает: `npx -y vibelane connect cursor`) |
| Docker | `docker run -i --rm -v "$PWD:/workspace" ghcr.io/ilyasazelkhanov-hash/vibelane:latest` |
| MCP Registry | `io.github.ilyasazelkhanov-hash/vibelane` |

Проверить установку в любой момент: `npx -y vibelane doctor`.

## Три способа запуска

1. **На вашем компьютере** (обычный): сервер выше. Все двенадцать инструментов: проверки, поиск уязвимостей, проверка в браузере, точки отката, выкладка.
2. **Удалённо и бесплатно на Cloudflare Workers**: только лёгкие инструменты, которым не нужны файлы: проверка спецификации, черновик задач, свежая документация. Вход через GitHub, пускают только логины из списка. Настройка: [docs/REMOTE.md](docs/REMOTE.md).
3. **Командный сервер на своём VPS**: все инструменты в Docker за HTTPS, у каждого человека своя папка, вход по одноразовым кодам приглашения. Одна команда: `bash deploy/install.sh team.example.com "Первый Человек"`. Подробности: [docs/TEAM-SERVER.md](docs/TEAM-SERVER.md).

## Что умеет

Семь шагов на одном пути: спецификация → навигация по коду → свежая документация → проверки → безопасность приложения → выкладка → журнал затрат.

«Готово» решают проверки, а не слова модели. Выкладка заблокирована, пока не пройдены проверки на утёкшие ключи, защиту строк (RLS), опасный код и уязвимые зависимости. За каждым обещанием стоит тест в CI. Открытый стенд замеров ([bench/](bench/README.md)) гоняет одни и те же задачи с набором и без него на одной модели: в первом прогоне обе стороны прошли все скрытые тесты, а с набором ушло примерно в 2,3 раза больше токенов ([результаты](bench/results/2026-12-21-deepseek-v4.1-flash-free.md)).

## План

| Этап | Что | Статус |
|---|---|---|
| 0 | Сверка фактов, каркас, манифесты, CI | готово |
| 1 | Ядро MCP: `start`, `run_checks`, `security_scan`, `docs_lookup`, `checkpoint` | готово |
| 2 | Навыки, хуки, CLI `setup` / `doctor` / `connect` | готово |
| 3 | Барьер безопасности и выкладка, шаблоны | готово |
| 4 | Бесплатные профили интеграций (включая `design`) | готово |
| 5 | Открытый стенд замеров | готово |
| 6 | Распространение, удалённый режим, командный сервер | готово |

## Для разработчиков

```
npm ci --ignore-scripts
npm run check
```

Выпуск: [docs/RELEASE.md](docs/RELEASE.md). Документы: [факты о платформах](docs/PLATFORM-FACTS.md), [архитектура](docs/ARCHITECTURE.md), [источники дизайна](docs/DESIGN-SOURCES.md), [безопасность](SECURITY.md).
