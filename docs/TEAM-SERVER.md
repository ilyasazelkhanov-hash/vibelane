# Командный сервер vibelane (режим 3)

Сервер для команды на своём VPS. Работают все двенадцать инструментов, включая проверки, поиск уязвимостей и проверку в браузере. У каждого человека своя папка на сервере, и чужие папки ему не видны. Вход: приложение открывает страницу, человек вводит одноразовый код приглашения. Код хранится только как хэш, после пяти неверных попыток вход закрывается. Токен живёт час и обновляется сам; повторное использование старого токена закрывает доступ.

Защита контейнера: работает не от root, файловая система только для чтения (писать можно только в `/data` и `/tmp`), все привилегии Linux сброшены, лимиты на процессор, память и число процессов. Caddy сам получает и продлевает сертификат HTTPS.

## Что нужно

- VPS с Linux, 2 ядра и 2 ГБ памяти или больше; открыты порты 80 и 443;
- домен, A-запись которого указывает на этот сервер;
- Docker: `curl -fsSL https://get.docker.com | sh`.

Ключи API не нужны.

## Установка одной командой

```
git clone https://github.com/ilyasazelkhanov-hash/vibelane && cd vibelane
sudo bash deploy/install.sh team.example.com "Имя Первого Человека"
```

Скрипт проверит Docker и домен, создаст `deploy/.env`, соберёт и запустит сервер, дождётся HTTPS и выдаст код приглашения. Адрес для приложений: `https://team.example.com/mcp`. Повторный запуск безопасен: настройки и список людей сохраняются.

## Люди

| Команда | Что делает |
|---|---|
| `deploy/people add "Имя"` | добавить человека и выдать код |
| `deploy/people invite "Имя"` | новый код (второе приложение, переустановка) |
| `deploy/people list` | кто подключён |
| `deploy/people remove "Имя"` | закрыть доступ сразу |
| `deploy/people restore "Имя" --days 30` | вернуть доступ, можно на срок |
| `deploy/people delete "Имя"` | убрать из списка (после `remove`) |

Код передайте человеку лично или в защищённом мессенджере. Он вводит его один раз, на странице входа после подключения сервера в приложении.

## Обновление и журнал

- Обновить: `git pull && sudo bash deploy/install.sh`.
- Журнал сервера: `docker compose -f deploy/docker-compose.yml --env-file deploy/.env logs vibelane`.
- Журнал входов и изменений доступа: `audit.log` в томе `/data/team`.

## Настройки (`deploy/.env`)

| Переменная | По умолчанию | Смысл |
|---|---|---|
| `DOMAIN` | — | домен сервера |
| `VIBELANE_LANG` | язык браузера | `ru` или `en` для страниц |
| `VIBELANE_REQUESTS_PER_MINUTE` | 120 | запросов в минуту на человека |
| `CPU_LIMIT`, `MEMORY_LIMIT` | 2, 2g | лимиты контейнера |

Без Docker (для проверки на своём компьютере): `PUBLIC_URL=http://localhost:8787 node packages/server/dist/bin.js serve`, затем `node packages/server/dist/bin.js people add "Имя"`.

---

# vibelane team server (mode 3)

A server for a team on your own VPS, with all twelve tools. Every person gets their own folder and cannot see the others. Sign-in: the app opens a page where the person types a one-time invite code. Only the code's hash is stored, and sign-in locks after five wrong tries. Tokens live one hour and refresh themselves; reuse of an old refresh token closes access.

The container runs as non-root on a read-only file system (writes only to `/data` and `/tmp`), drops all Linux capabilities and has CPU, memory and process limits. Caddy gets and renews the HTTPS certificate.

Needs: a Linux VPS (2 CPU, 2 GB or more) with ports 80 and 443 open, a domain with an A record to it, and Docker (`curl -fsSL https://get.docker.com | sh`). No API keys.

```
git clone https://github.com/ilyasazelkhanov-hash/vibelane && cd vibelane
sudo bash deploy/install.sh team.example.com "First Person"
```

The app address is `https://team.example.com/mcp`. Manage people with `deploy/people add | invite | list | remove | restore | delete "Name"`. Update with `git pull && sudo bash deploy/install.sh`. Settings live in `deploy/.env` (table above).

Автор: Ильяс Азелханов. Telegram: [@elazart](https://t.me/elazart), Instagram: @elazart.
