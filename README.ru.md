# vibelane

Бесплатный набор для вайбкодинга: MCP-сервер, навыки и плагины. С ним ИИ-агент в Claude Code, OpenAI Codex и Google Antigravity доводит приложение от идеи до работающего, проверенного и выложенного результата. Подходит и тем, кто не умеет программировать.

Автор: Ильяс Азелханов. Telegram: [@elazart](https://t.me/elazart), Instagram: @elazart.

> **Статус: версия 0.1.0, разработка на паузе** (что сделано, что осталось и когда возвращаться: [docs/FREEZE.md](docs/FREEZE.md)). **В npm пакета vibelane нет.** Если встретите там пакет с таким именем, он не наш: не запускайте его.

[English version](README.md)

## Честно о «бесплатно»

Набор и все его инструменты бесплатны (лицензия MIT, без платных функций, телеметрия выключена). **За модели платите своей платформе**: Claude Code нужен платный план или ключ API, у бесплатных Codex и Antigravity жёсткие лимиты. Набор этого не меняет.

## Установка

Нужны git и Node.js 22 или новее: без ключей, аккаунтов и карты. Скачайте копию один раз и не удаляйте папку:

```
git clone https://github.com/ilyasazelkhanov-hash/vibelane
cd vibelane
npm ci --ignore-scripts
npm run build
```

Все команды ниже — это `node <папка>/packages/server/dist/bin.js …`, где `<папка>` — эта копия. Запускайте их в папке своего проекта.

| Что | Команда |
|---|---|
| Ограждения в вашем проекте: AGENTS.md, хуки агента и git, CI | `node <папка>/packages/server/dist/bin.js setup` (сначала покажет план и спросит) |
| Подключить сервер к Claude Code, Codex или Antigravity | `node <папка>/packages/server/dist/bin.js connect claude --write` (или `codex`, `antigravity`) |
| Подключить к VS Code или Cursor | `node <папка>/packages/server/dist/bin.js connect vscode` (или `cursor`) напечатает, что добавить |
| Проверить установку в любой момент | `node <папка>/packages/server/dist/bin.js doctor` |

Навыки и хуки можно поставить и плагином. Сервер плагин не запускает: для этого нужен `connect`.

| Где | Команда |
|---|---|
| Claude Code | `claude plugin marketplace add ilyasazelkhanov-hash/vibelane`, затем `claude plugin install vibelane@vibelane` |
| OpenAI Codex | `codex plugin marketplace add ilyasazelkhanov-hash/vibelane` |
| Google Antigravity | `agy plugin install https://github.com/ilyasazelkhanov-hash/vibelane` |

Сервер можно запустить и без копии:

| Где | Как |
|---|---|
| Claude Desktop | скачайте `vibelane-<версия>.mcpb` в [Releases](https://github.com/ilyasazelkhanov-hash/vibelane/releases) и откройте его |
| Docker | `docker run -i --rm -v "$PWD:/workspace" ghcr.io/ilyasazelkhanov-hash/vibelane:latest` |

## Три способа запуска

1. **На вашем компьютере** (обычный): сервер выше. Все двенадцать инструментов: проверки, поиск уязвимостей, проверка в браузере, точки отката, выкладка.
2. **Удалённо и бесплатно на Cloudflare Workers**: только лёгкие инструменты, которым не нужны файлы: проверка спецификации, черновик задач, свежая документация. Вход через GitHub, пускают только логины из списка. Настройка: [docs/REMOTE.md](docs/REMOTE.md).
3. **Командный сервер на своём VPS**: все инструменты в Docker за HTTPS, у каждого человека своя папка, вход по одноразовым кодам приглашения. Одна команда: `bash deploy/install.sh team.example.com "Первый Человек"`. Подробности: [docs/TEAM-SERVER.md](docs/TEAM-SERVER.md).

## Что умеет

Семь шагов на одном пути: спецификация → навигация по коду → свежая документация → проверки → безопасность приложения → выкладка → журнал затрат.

«Готово» решают проверки, а не слова модели. Выкладка заблокирована, пока не пройдены проверки на утёкшие ключи, защиту строк (RLS), опасный код и уязвимые зависимости. За каждым обещанием стоит тест в CI. Открытый стенд замеров ([bench/](bench/README.md)) гоняет одни и те же задачи с набором и без него на одной модели: в первом прогоне обе стороны прошли все скрытые тесты, а с набором ушло примерно в 2,3 раза больше токенов ([результаты](bench/results/2026-12-21-deepseek-v4.1-flash-free.md)); во втором, на более трудной задаче с Supabase, снова прошли обе при примерно равном расходе токенов ([результаты](bench/results/2026-12-26-notes-rls-deepseek-v4.1-flash-free.md)). Польза не доказана, поэтому разработка [на паузе](docs/FREEZE.md).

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
