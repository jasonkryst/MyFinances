#!/usr/bin/env sh
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-7}"
TIMESTAMP=$(date +%Y%m%d-%H%M%S)
# The app version this data belongs to (#897); pre-update-backup.sh sets its own label.
LABEL="${BACKUP_LABEL:-}"
if [ -z "$LABEL" ]; then
    VERSION=$(sh "$(dirname "$0")/db-version.sh") || VERSION=unknown
    case "$VERSION" in
        [0-9]*) LABEL="v$VERSION" ;;
        *) LABEL=unknown ;;
    esac
fi
FILE="$BACKUP_DIR/myfinances-$TIMESTAMP-$LABEL.dump"
# #934: the attachments' files go in a tar beside the dump, same name.
TAR="${FILE%.dump}.attachments.tar"
ATTACHMENTS_DIR="${ATTACHMENTS_DIR:-/data/attachments}"

PARTIAL="$FILE.partial"
TAR_PARTIAL="$TAR.partial"

mkdir -p "$BACKUP_DIR"

# A failed pg_dump must never leave a file that looks like a backup (#656: a
# failed run left a 0-byte .dump). Dump to .partial, rename only on success.
trap 'rm -f "$PARTIAL" "$TAR_PARTIAL"' EXIT

# The password is the POSTGRES_PASSWORD environment variable (8.0.0). Strip
# CR/LF: a .env saved on Windows can end a value in CR, and initdb drops it when
# it sets the password, so the raw value would fail to authenticate (#656).
PGPASSWORD=$(printf '%s' "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is not set}" | tr -d '\r\n') \
    pg_dump -h postgres -U myfinances -d myfinances -Fc -f "$PARTIAL"

mv "$PARTIAL" "$FILE"
echo "Backup written: $FILE ($(wc -c < "$FILE") bytes)"

# After the dump, so the tar holds every file the dump's rows name (an upload
# in between adds a file no row names, which the server's nightly sweep
# removes). .tmp holds uploads in flight: never part of a backup. A file
# deleted while tar reads the folder makes it fail, so try a few times.
case "$(printf '%s' "${BACKUP_ATTACHMENTS:-true}" | tr -d '\r\n' | tr 'A-Z' 'a-z')" in
    false|0|no|off) echo "BACKUP_ATTACHMENTS is off: no attachments tar" ;;
    *)
        if [ -d "$ATTACHMENTS_DIR" ]; then
            tries=0
            until tar -cf "$TAR_PARTIAL" -C "$ATTACHMENTS_DIR" --exclude=./.tmp --exclude=./.orphaned .; do
                tries=$((tries + 1))
                [ "$tries" -lt 3 ] || { echo "ERROR: could not write $TAR (the database backup $FILE is fine)" >&2; exit 1; }
                sleep 2
            done
            mv "$TAR_PARTIAL" "$TAR"
            echo "Attachments written: $TAR ($(wc -c < "$TAR") bytes)"
        else
            echo "No $ATTACHMENTS_DIR here: no attachments tar (mount the attachments volume to back them up)"
        fi
        ;;
esac

# Prune files older than RETENTION_DAYS, except the ones from before an update
# (pre-update-backup.sh keeps the last few of those)
find "$BACKUP_DIR" -name "myfinances-*.dump" ! -name "*-before-v*" -mtime +"$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -name "myfinances-*.attachments.tar" ! -name "*-before-v*" -mtime +"$RETENTION_DAYS" -delete
# A run killed mid-dump (container stopped) can't reach its EXIT trap.
find "$BACKUP_DIR" \( -name "myfinances-*.dump.partial" -o -name "myfinances-*.attachments.tar.partial" \) -mmin +60 -delete
echo "Pruned backups older than $RETENTION_DAYS days"
