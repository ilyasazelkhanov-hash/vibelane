#!/usr/bin/env bash
# Start the vibelane team server with one command. Run it on the server, from the repository folder:
#
#   bash deploy/install.sh team.example.com "First Person"
#
# Checks Docker and the domain, creates deploy/.env, builds and starts the server, waits for HTTPS
# and prints an invite code for the first person. Safe to run again: .env and the people list are kept.
set -euo pipefail
cd "$(dirname "$0")"

say()  { printf '%s\n' "$*"; }
fail() { printf '\n✗ %s\n' "$*" >&2; exit 1; }

domain="${1:-}"; person="${2:-}"
case "$domain" in -h|--help) sed -n '2,7p' install.sh | sed 's/^# \{0,1\}//'; exit 0;; esac
LOGS="docker compose -f deploy/docker-compose.yml --env-file deploy/.env logs"

# ---- 1. Docker ----
command -v docker >/dev/null 2>&1 || fail "Docker is not installed. Install it: curl -fsSL https://get.docker.com | sh  — then run this script again. / Docker не установлен."
docker compose version >/dev/null 2>&1 || fail "Docker has no compose command. Update Docker: curl -fsSL https://get.docker.com | sh / В Docker нет compose."
docker info >/dev/null 2>&1 || fail "Docker does not answer. Run as root: sudo bash deploy/install.sh ... / Docker не отвечает: запустите через sudo."

# ---- 2. Domain ----
if [ -z "$domain" ] && [ -f .env ]; then domain="$(sed -n 's/^DOMAIN=//p' .env | head -1 | tr -d '\r"')"; fi
if [ -z "$domain" ] || [ "$domain" = "team.example.com" ]; then
  [ -t 0 ] || fail "Give the domain: bash deploy/install.sh your.domain \"Name\" / Укажите домен."
  read -r -p "Server domain (for example team.mycompany.com) / Домен сервера: " domain
fi
domain="$(printf '%s' "$domain" | tr '[:upper:]' '[:lower:]' | sed -e 's#^https\{0,1\}://##' -e 's#/.*$##')"
printf '%s' "$domain" | grep -Eq '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,}|xn--[a-z0-9-]{2,59})$' \
  || fail "\"$domain\" does not look like a domain. It should look like team.example.com / Не похоже на домен."
if command -v getent >/dev/null 2>&1 && ! getent hosts "$domain" >/dev/null 2>&1; then
  fail "The domain $domain does not point anywhere yet. Create an A record to this server's address at your registrar, wait a few minutes and run again. / Домен пока никуда не указывает: создайте A-запись."
fi

# ---- 3. Settings ----
if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
  say "✓ Created deploy/.env / Создан deploy/.env"
fi
sed -i "s|^DOMAIN=.*|DOMAIN=$domain|" .env
grep -q "^DOMAIN=$domain\$" .env || printf '\nDOMAIN=%s\n' "$domain" >> .env

# ---- 4. Build and start ----
say "Building and starting the server; the first build takes a few minutes. / Собираю и запускаю сервер."
docker compose --env-file .env up -d --build || fail "Build or start failed, the reason is above. Common causes: ports 80 and 443 are busy, or there is too little memory. / Сборка не удалась, причина выше."

ready=""
for _ in $(seq 1 60); do
  if docker compose --env-file .env exec -T vibelane node -e "fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" >/dev/null 2>&1; then ready=1; break; fi
  sleep 2
done
[ -n "$ready" ] || fail "The server did not answer in two minutes. Look at the log: $LOGS vibelane / Сервер не ответил, смотрите журнал."
say "✓ The server is running / Сервер работает"

# ---- 5. HTTPS ----
https=""
if command -v curl >/dev/null 2>&1; then
  say "Waiting for the HTTPS certificate for $domain (up to four minutes)..."
  for _ in $(seq 1 80); do
    if curl -fsS --max-time 5 "https://$domain/health" >/dev/null 2>&1; then https=1; break; fi
    sleep 3
  done
  if [ -n "$https" ]; then say "✓ https://$domain/health answers"
  else
    say "! https://$domain/health does not answer yet. Check: the A record points to THIS server; ports 80 and 443 are open; the certificate log: $LOGS caddy"
    say "  Nothing needs a restart after a fix: the certificate is issued by itself. / Проверьте A-запись и порты 80 и 443."
  fi
fi

# ---- 6. First person ----
if [ -n "$person" ]; then ./people add "$person" || say "  (no new invite, the reason is above; list: deploy/people list)"; fi

say ""
say "Address for apps / Адрес для приложений:  https://$domain/mcp"
say "  Give someone access / Дать доступ:      deploy/people add \"Name\""
say "  Who is connected / Кто подключён:       deploy/people list"
say "  Close access now / Закрыть доступ:      deploy/people remove \"Name\""
say "  Update / Обновить:                      git pull && bash deploy/install.sh"
