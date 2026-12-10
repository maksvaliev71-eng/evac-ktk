#!/bin/bash
# Обновление и перезапуск одной командой:  bash deploy/deploy.sh
# Забирает свежий код из git, собирает образ, перезапускает контейнер. Данные (/srv/evac-data) не трогаются.
set -e
cd "$(dirname "$0")/.."
DATA=${DATA_DIR:-/srv/evac-data}
mkdir -p "$DATA"
git pull --ff-only
docker build -t evac .
docker rm -f evac >/dev/null 2>&1 || true
if docker ps -a --format '{{.Names}}' | grep -qx caddy; then
  # включён HTTPS: приложение слушает только локальный адрес, наружу его отдаёт Caddy
  docker run -d --name evac --restart always --network host -e PORT=8080 -e HOST=127.0.0.1 -v "$DATA":/data evac
  echo "Готово. Сайт доступен через HTTPS (адрес: $(cat /srv/evac-site.txt 2>/dev/null || echo 'см. setup-https.sh'))"
else
  docker run -d --name evac --restart always --network host -e PORT=80 -v "$DATA":/data evac
  echo "Готово. Сайт доступен по http://<IP сервера>/ (HTTPS ещё не включён: bash deploy/setup-https.sh)"
fi
