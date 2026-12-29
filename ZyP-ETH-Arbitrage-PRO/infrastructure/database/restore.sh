#!/bin/sh
# Refacerea dintr-o copie: opreste intai motorul (docker compose stop backend), apoi
#   docker compose run --rm --entrypoint sh backup /scripts/restore.sh /backups/zyp-....dump
set -eu
F=${1:?spune ce copie refac, de exemplu /backups/zyp-20261229-030000.dump}
[ -f "$F.sha256" ] && sha256sum -c "$F.sha256"
pg_restore --list "$F" > /dev/null
pg_restore --clean --if-exists --no-owner --single-transaction --dbname="${PGDATABASE:-zyp}" "$F"
echo "refacut din $F"
