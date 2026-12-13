#!/usr/bin/env sh
# Healthcheck for the docker-compose `backup` service (design 2026-12-10,
# part A). Healthy only when a recent, readable backup exists:
#   1. crond is running;
#   2. the newest finished dump (myfinances-*.dump; a dump in progress is
#      *.dump.partial and is never judged, see docker-backup.sh) exists;
#   3. it is not empty;
#   4. it is younger than BACKUP_MAX_AGE_HOURS (default 26);
#   5. pg_restore can read its table of contents.
# A failure prints one line naming the check (docker inspect's health log).
# Copied into the image (server/backup.Dockerfile) and run through sh; keep
# this file LF-only.
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
# A .env saved on Windows can end a value in CR (#656): strip it. Anything
# that is not a positive whole number falls back to the default.
HOURS=$(printf '%s' "${BACKUP_MAX_AGE_HOURS:-26}" | tr -d '\r\n')
case "$HOURS" in
    ''|*[!0-9]*|0) HOURS=26 ;;
esac

fail() {
    echo "unhealthy: $1"
    exit 1
}

pgrep -x crond > /dev/null || fail "crond is not running"

# Newest by modification time; the glob matches finished dumps only.
NEWEST=$(ls -t "$BACKUP_DIR"/myfinances-*.dump 2> /dev/null | head -n 1 || true)
[ -n "$NEWEST" ] || fail "no backup in $BACKUP_DIR"
[ -s "$NEWEST" ] || fail "newest backup $NEWEST is empty"
[ -n "$(find "$NEWEST" -mmin -"$((HOURS * 60))")" ] \
    || fail "newest backup $NEWEST is older than $HOURS hours"
pg_restore -l "$NEWEST" > /dev/null 2>&1 || fail "pg_restore cannot read $NEWEST"

echo "healthy: $NEWEST"
