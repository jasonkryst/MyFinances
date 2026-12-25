#!/usr/bin/env sh
# The docker-compose `pre-update-backup` service (#897). It runs once, before the
# server starts and migrates the database. When the database last ran on another
# version than this image's, it takes a backup named after both:
#   myfinances-<time>-v8.33.0-before-v8.34.0.dump
# The server waits for it to succeed, so a failed backup stops the update with
# the database untouched. An ordinary restart or a new install takes no backup.
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
HERE=$(dirname "$0")
NEW=$(cat "${APP_VERSION_FILE:-/etc/myfinances-version}")

case "$(printf '%s' "${PRE_UPDATE_BACKUP:-true}" | tr -d '\r\n' | tr 'A-Z' 'a-z')" in
    false|0|no|off) echo "PRE_UPDATE_BACKUP is off: no backup before starting v$NEW"; exit 0 ;;
esac

stop_update() {
    echo "ERROR: $1" >&2
    echo "The update to v$NEW was stopped and the database was not changed. Fix the problem and run" >&2
    echo "'docker compose up -d' again (redeploy the stack in Portainer), or go back to the old version." >&2
    echo "To update without a backup, set PRE_UPDATE_BACKUP=false. See DEPLOYMENT.md, \"Backups before an update\"." >&2
    exit 1
}

OLD=$(sh "$HERE/db-version.sh") || stop_update "could not read the database's version."
case "$OLD" in
    empty) echo "New install: nothing to back up"; exit 0 ;;
    "$NEW") echo "The database already runs v$NEW: no update, no backup"; exit 0 ;;
    unknown) FROM=unknown ;;
    *) FROM="v$OLD" ;;
esac

echo "Updating $FROM to v$NEW: backing up first"
LABEL="$FROM-before-v$NEW"
BACKUP_LABEL="$LABEL" sh "$HERE/docker-backup.sh" || stop_update "the backup failed."
NEWEST=$(ls -t "$BACKUP_DIR"/myfinances-*-"$LABEL".dump | head -n 1)
pg_restore -l "$NEWEST" > /dev/null || stop_update "the backup $NEWEST cannot be read."

# These have their own limit: docker-backup.sh prunes the others by age.
KEEP=$(printf '%s' "${PRE_UPDATE_BACKUPS_KEPT:-5}" | tr -d '\r\n')
case "$KEEP" in
    ''|*[!0-9]*|0) KEEP=5 ;;
esac
ls -t "$BACKUP_DIR"/myfinances-*-before-v*.dump | tail -n +"$((KEEP + 1))" | while IFS= read -r old; do
    rm -f "$old" "${old%.dump}.attachments.tar"
    echo "Removed $old (keeping the last $KEEP from before an update)"
done
