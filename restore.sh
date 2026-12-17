#!/usr/bin/env bash
# Restore the Postgres data volume from a backup.sh (or backup service) dump.
# DESTRUCTIVE: replaces every object in the myfinances database with the dump.
#
# All or nothing: the dump is checked before anything is touched, and the
# restore runs as one transaction, so an error (a cut-off or broken dump)
# rolls everything back and the database is left as it was. The server is
# stopped for the restore and started again afterwards, whatever the outcome.
#
#   ./restore.sh [--yes] <path-to-dump-file>
set -euo pipefail

# Prevent Git Bash on Windows from rewriting the container-internal /tmp/...
# path below into a host Windows path before it reaches `docker compose exec`.
# No-op on Linux/macOS.
export MSYS_NO_PATHCONV=1

usage() {
    echo "Usage: ./restore.sh [--yes] <path-to-dump-file>" >&2
    echo "  --yes   skip the confirmation prompt" >&2
    exit 1
}

YES=0
FILE=""
for arg in "$@"; do
    case "$arg" in
        --yes) YES=1 ;;
        -*) usage ;;
        *) [ -z "$FILE" ] || usage; FILE="$arg" ;;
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
# With path conversion off, docker.exe needs a Windows path, not /c/...
if command -v cygpath > /dev/null 2>&1; then
    FILE="$(cygpath -m "$FILE")"
fi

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

if [ "$YES" != 1 ]; then
    echo "This will REPLACE all data in the myfinances-postgres database with the"
    echo "contents of $FILE. The server is stopped during the restore."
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

echo "Done."
