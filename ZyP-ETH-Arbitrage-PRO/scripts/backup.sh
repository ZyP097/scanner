#!/bin/sh
# O copie completa a bazei de date, verificata, cu pastrare pe KEEP_DAYS zile. Ruleaza zilnic in containerul "backup".
set -eu
DIR=${BACKUP_DIR:-/backups}; KEEP=${KEEP_DAYS:-14}; mkdir -p "$DIR"; umask 077
F="$DIR/zyp-$(date -u +%Y%m%d-%H%M%S).dump"
pg_dump --format=custom --compress=9 --no-owner --file="$F.tmp"
pg_restore --list "$F.tmp" > /dev/null   # o copie care nu se poate citi nu este o copie
mv "$F.tmp" "$F"; sha256sum "$F" > "$F.sha256"
find "$DIR" -name 'zyp-*.dump*' -mtime "+$KEEP" -delete
echo "copie de siguranta: $F ($(wc -c < "$F") octeti)"
