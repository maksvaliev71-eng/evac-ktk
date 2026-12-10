#!/bin/bash
# Восстановление из копии:  bash deploy/restore.sh /srv/evac-backups/evac-2026-12-10-0330.tgz  (для .enc — пароль из /root/.evac-backup-pass)
set -e
F="$1"; [ -f "$F" ] || { echo "Укажите файл копии"; exit 1; }
DATA=${DATA_DIR:-/srv/evac-data}
docker stop evac >/dev/null 2>&1 || true
mv "$DATA" "$DATA.before-restore.$(date +%s)" 2>/dev/null || true
T=$(mktemp -d)
if [[ "$F" == *.enc ]]; then openssl enc -d -aes-256-cbc -pbkdf2 -pass file:/root/.evac-backup-pass -in "$F" -out "$T/b.tgz"; F="$T/b.tgz"; fi
tar xzf "$F" -C "$(dirname "$DATA")"
rm -rf "$T"
docker start evac >/dev/null 2>&1 || echo "Контейнер не найден: запустите bash deploy/deploy.sh"
echo "Восстановлено из копии. Предыдущие данные сохранены рядом: $DATA.before-restore.*"
