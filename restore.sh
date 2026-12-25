#!/usr/bin/env bash
# Restore the Postgres data volume from a backup.sh (or backup service) dump.
# DESTRUCTIVE: replaces every object in the myfinances database with the dump.
#
# All or nothing: the dump is checked before anything is touched, and the
# restore runs as one transaction, so an error (a cut-off or broken dump)
# rolls everything back and the database is left as it was. The server is
# stopped for the restore and started again afterwards, whatever the outcome.
#
# Attachments (#934): give the .attachments.tar written beside the dump as the
# second argument and the attachments volume is replaced with it, after the
# database restore succeeded. Without it the files stay as they are (an
# attachment whose file is not there shows as missing).
#
#   ./restore.sh [--yes] <path-to-dump-file> [<path-to-attachments-tar>]
set -euo pipefail

# Prevent Git Bash on Windows from rewriting the container-internal /tmp/...
# path below into a host Windows path before it reaches `docker compose exec`.
# No-op on Linux/macOS.
export MSYS_NO_PATHCONV=1

usage() {
    echo "Usage: ./restore.sh [--yes] <path-to-dump-file> [<path-to-attachments-tar>]" >&2
    echo "  --yes   skip the confirmation prompt" >&2
    exit 1
}

YES=0
FILE=""
TAR=""
for arg in "$@"; do
    case "$arg" in
        --yes) YES=1 ;;
        -*) usage ;;
        *)
            if [ -z "$FILE" ]; then FILE="$arg"
            elif [ -z "$TAR" ]; then TAR="$arg"
            else usage
            fi
            ;;
    esac
done
[ -n "$FILE" ] || usage

if [ ! -f "$FILE" ]; then
    echo "ERROR: $FILE not found (or not a file); the database was not touched." >&2
    exit 1
fi
if [ ! -s "$FILE" ]; then
    echo "ERROR: $FILE is empty; the database was not touched." >&2
    exit 1
fi
if [ -n "$TAR" ] && { [ ! -f "$TAR" ] || [ ! -s "$TAR" ]; }; then
    echo "ERROR: $TAR not found or empty; the database was not touched." >&2
    exit 1
fi
# With path conversion off, docker.exe needs a Windows path, not /c/...
if command -v cygpath > /dev/null 2>&1; then
    FILE="$(cygpath -m "$FILE")"
fi

# A one-off container of the server image, with the attachments volume mounted.
attachments_shell() { docker compose run --rm --no-deps -T --entrypoint sh server -c "$1"; }

if [ -z "$(docker compose ps --status running -q postgres)" ]; then
    echo "ERROR: postgres is not running; start it with 'docker compose up -d postgres'. Nothing was changed." >&2
    exit 1
fi

CONTAINER_TMP="/tmp/myfinances-restore-$(date +%Y%m%d-%H%M%S).dump"
CONTAINER_SCRIPT="$CONTAINER_TMP.sh"
SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/server/scripts/restore-dump.sh"
SERVER_WAS_RUNNING=0
SERVER_STOPPED=0
RESTORING=0

cleanup() {
    # Interrupted mid-restore (Ctrl+C): that kills the docker client here, not
    # the restore it started in the container, which would carry on and
    # commit. Stop it, so its transaction rolls back, before the server starts.
    if [ "$RESTORING" = 1 ]; then
        echo "Interrupted: stopping the restore..." >&2
        docker compose exec -T postgres pkill -TERM -f "$CONTAINER_TMP" > /dev/null 2>&1 || true
        local rc=0
        wait "$RESTORE_PID" 2> /dev/null || rc=$?
        if [ "$rc" = 0 ]; then
            echo "The restore had already finished before it could be stopped: the database holds the restored data." >&2
        else
            echo "Restore stopped; the transaction was rolled back and the database is unchanged." >&2
        fi
    fi
    docker compose exec -T postgres rm -f "$CONTAINER_TMP" "$CONTAINER_TMP.restore" "$CONTAINER_SCRIPT" > /dev/null 2>&1 || true
    if [ "$SERVER_STOPPED" = 1 ] && [ "$SERVER_WAS_RUNNING" = 1 ]; then
        echo "Starting the server again."
        docker compose start server > /dev/null || echo "WARNING: could not start the server; run 'docker compose start server'." >&2
    fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if command -v cygpath > /dev/null 2>&1; then
    SCRIPT="$(cygpath -m "$SCRIPT")"
fi
docker compose cp "$FILE" "postgres:$CONTAINER_TMP"
docker compose cp "$SCRIPT" "postgres:$CONTAINER_SCRIPT"

# The table of contents comes first in a custom-format dump: this catches a
# wrong file or a broken header. A file cut off later is caught by the
# one-transaction restore below, which then rolls back.
if ! docker compose exec -T postgres pg_restore -l "$CONTAINER_TMP" > /dev/null; then
    echo "ERROR: $FILE is not a readable pg_dump archive; the database was not touched." >&2
    exit 1
fi

# The whole tar is read here, so a cut-off or wrong file is refused now; and no
# entry may point outside the attachments folder.
if [ -n "$TAR" ]; then
    # tar warns (on stderr) when it strips a leading / or ../ from a name: any
    # warning refuses the tar. Only plain files and folders: busybox lists a
    # symlink as l... and a hard link as "name -> target".
    if ! attachments_shell 'tar -tvf - 2> /tmp/err > /tmp/list && [ ! -s /tmp/err ] && ! grep -Eq "^[^d-]| -> " /tmp/list' < "$TAR"; then
        echo "ERROR: $TAR is not a readable attachments tar; the database was not touched." >&2
        exit 1
    fi
fi

if [ "$YES" != 1 ]; then
    echo "This will REPLACE all data in the myfinances-postgres database with the"
    echo "contents of $FILE. The server is stopped during the restore."
    [ -z "$TAR" ] || echo "The attachments are replaced with the files in $TAR."
    read -r -p "Type 'yes' to continue: " CONFIRM
    if [ "$CONFIRM" != "yes" ]; then
        echo "Aborted."
        exit 1
    fi
fi

if [ -n "$(docker compose ps --status running -q server)" ]; then
    SERVER_WAS_RUNNING=1
fi
SERVER_STOPPED=1
docker compose stop server > /dev/null

echo "Restoring $FILE -> myfinances-postgres"
# In the background with `wait`: bash runs a trap only after the foreground
# command ends, so a Ctrl+C or TERM during a foreground restore would wait for
# it to commit. `wait` returns at once on a signal and the trap stops it.
docker compose exec -T postgres sh "$CONTAINER_SCRIPT" "$CONTAINER_TMP" &
RESTORE_PID=$!
RESTORING=1
RESTORE_RC=0
wait "$RESTORE_PID" || RESTORE_RC=$?
RESTORING=0
if [ "$RESTORE_RC" != 0 ]; then
    echo "ERROR: Restore failed; the transaction was rolled back and the database is unchanged." >&2
    exit 1
fi

if [ -n "$TAR" ]; then
    echo "Restoring the attachments from $TAR"
    if ! attachments_shell 'set -e; find /data/attachments -mindepth 1 -delete; tar -xf - -C /data/attachments' < "$TAR"; then
        echo "ERROR: the database was restored, but the attachments were not; run the same command again." >&2
        exit 1
    fi
else
    echo "WARNING: the attachments were not restored. The files on the attachments volume stay; any the restored" >&2
    echo "database does not name are moved to .orphaned in the volume within a day and deleted 30 days later," >&2
    echo "and an attachment whose file is not there shows as missing. Give the .attachments.tar beside the dump" >&2
    echo "as a second argument to restore them." >&2
fi

echo "Done."
