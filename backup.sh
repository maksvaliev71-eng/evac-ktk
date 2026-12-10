#!/bin/bash
# Резервная копия данных (бесплатно).
#   bash deploy/backup.sh            — сделать копию сейчас
#   bash deploy/backup.sh --install  — ставить в cron каждую ночь в 03:30
# Копии лежат в /srv/evac-backups (последние 14). Если на сервере настроен rclone с удалённым хранилищем
# "gdrive" (Google Drive, 15 ГБ бесплатно) — копия дополнительно уходит туда. Если создан файл /root/.evac-backup-pass,
# архив шифруется этим паролем (AES-256).
set -e
DATA=${DATA_DIR:-/srv/evac-data}; OUT=${BACKUP_DIR:-/srv/evac-backups}
if [ "$1" = "--install" ]; then
  S="$(cd "$(dirname "$0")" && pwd)/backup.sh"
  (crontab -l 2>/dev/null | grep -v "evac.*backup.sh"; echo "30 3 * * * bash $S >> /var/log/evac-backup.log 2>&1 # evac backup") | crontab -
  echo "Готово: копия будет делаться каждую ночь в 03:30. Лог: /var/log/evac-backup.log"; exit 0
fi
mkdir -p "$OUT"
F="$OUT/evac-$(date +%F-%H%M).tgz"
tar czf "$F" -C "$(dirname "$DATA")" "$(basename "$DATA")"
if [ -f /root/.evac-backup-pass ]; then
  openssl enc -aes-256-cbc -pbkdf2 -salt -pass file:/root/.evac-backup-pass -in "$F" -out "$F.enc" && rm "$F"; F="$F.enc"
fi
ls -1t "$OUT"/evac-* 2>/dev/null | tail -n +15 | xargs -r rm -f
if command -v rclone >/dev/null 2>&1 && rclone listremotes 2>/dev/null | grep -q '^gdrive:'; then
  rclone copy "$F" gdrive:evac-backups && echo "Отправлено в Google Drive"
fi
echo "Копия: $F ($(du -h "$F" | cut -f1))"
