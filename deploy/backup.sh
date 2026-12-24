#!/usr/bin/env bash
# Writes one safety copy of the database, checks that it can be read, and removes the copies that are too old.
set -euo pipefail
umask 077

FOLDER="${BACKUP_FOLDER:-/srv/cradlepath/backup}"
CONTAINER="${DATABASE_CONTAINER:-cradlepath-db-1}"
# The consent text tells parents this number. Change both together.
KEEP_DAYS=14

copy="$FOLDER/cradlepath-$(date -u +%Y%m%dT%H%M%SZ).dump"
trap 'rm -f "$copy.part"' EXIT
docker exec "$CONTAINER" pg_dump -U cradlepath -d cradlepath --format=custom > "$copy.part"
docker exec -i "$CONTAINER" pg_restore --list < "$copy.part" | grep -q "TABLE DATA .* child " \
  || { echo "The copy has no children table. It is not kept." >&2; exit 1; }
mv "$copy.part" "$copy"
# Only after a good copy, so that a broken backup never removes the last good one.
find "$FOLDER" -maxdepth 1 -name 'cradlepath-*.dump' -mmin +$((KEEP_DAYS * 24 * 60)) -delete
echo "Saved $copy"
