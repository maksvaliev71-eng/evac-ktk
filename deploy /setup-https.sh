#!/bin/bash
# Включает бесплатный HTTPS (Caddy + сертификат Let's Encrypt).
#   bash deploy/setup-https.sh                 — адрес вида 185-12-34-56.sslip.io (без покупки домена)
#   bash deploy/setup-https.sh evac.duckdns.org — свой домен или поддомен (A-запись должна указывать на IP сервера)
# Нужно, чтобы входящие порты 80 и 443 были открыты (в панели Reg.ru и в ufw, если он включён).
set -e
cd "$(dirname "$0")/.."
DOMAIN="$1"
if [ -z "$DOMAIN" ]; then
  IP=$(curl -4 -s --max-time 10 https://api.ipify.org || true)
  [ -z "$IP" ] && IP=$(curl -4 -s --max-time 10 https://ifconfig.me || true)
  [ -z "$IP" ] && { echo "Не удалось определить внешний IP. Запустите: bash deploy/setup-https.sh ваш.домен"; exit 1; }
  DOMAIN="${IP//./-}.sslip.io"
fi
echo "Адрес сайта будет: https://$DOMAIN"
mkdir -p /srv/caddy
cat > /srv/caddy/Caddyfile <<CADDY
$DOMAIN {
	encode gzip
	reverse_proxy 127.0.0.1:8080
}
CADDY
echo "$DOMAIN" > /srv/evac-site.txt
# освобождаем порт 80 для Caddy: приложение уходит на 127.0.0.1:8080
docker rm -f caddy >/dev/null 2>&1 || true
docker run -d --name caddy --restart always --network host -v /srv/caddy/Caddyfile:/etc/caddy/Caddyfile -v /srv/caddy/data:/data caddy:2
DATA=${DATA_DIR:-/srv/evac-data}
docker rm -f evac >/dev/null 2>&1 || true
docker run -d --name evac --restart always --network host -e PORT=8080 -e HOST=127.0.0.1 -v "$DATA":/data evac
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then ufw allow 80/tcp; ufw allow 443/tcp; fi
echo
echo "Готово. Подождите около минуты (Caddy получает сертификат) и откройте https://$DOMAIN"
echo "Проверка: docker logs caddy --tail 20"
