#!/usr/bin/env bash
# Back up the Postgres data volume used by the optional self-hosted backend.
# Writes a pg_dump custom-format archive (restorable with restore.sh) to
# BACKUP_DIR (default ./backups). Safe to run against a live stack -- pg_dump
# takes a consistent snapshot without blocking normal reads/writes.
#
# Dumps to a temp path inside the postgres container first, then copies it
# out with `docker compose cp` -- piping pg_dump's binary output straight
# through a shell redirect is not reliably byte-safe on every platform
# (notably PowerShell on Windows), so both backup.sh and backup.ps1 use this
# same two-step approach.
set -euo pipefail

# Prevent Git Bash on Windows from rewriting the container-internal /tmp/...
# path below into a host Windows path before it reaches `docker compose exec`.
# No-op on Linux/macOS.
export MSYS_NO_PATHCONV=1

BACKUP_DIR="${BACKUP_DIR:-backups}"
TIMESTAMP=$(date +%Y%m%d-%H%M%S)
# The app version the data belongs to (#897); "unknown" before 8.33.0.
VERSION=$(docker compose exec -T postgres psql -U myfinances -d myfinances -XtAc \
    "SELECT version FROM app_versions ORDER BY id DESC LIMIT 1" 2> /dev/null | tr -d '\r\n' || true)
if [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then LABEL="v$VERSION"; else LABEL=unknown; fi
FILE="$BACKUP_DIR/myfinances-$TIMESTAMP-$LABEL.dump"
CONTAINER_TMP="/tmp/myfinances-backup-$TIMESTAMP.dump"

mkdir -p "$BACKUP_DIR"

echo "Backing up myfinances-postgres -> $FILE"
docker compose exec -T postgres pg_dump -U myfinances -d myfinances -Fc -f "$CONTAINER_TMP"
docker compose cp "postgres:$CONTAINER_TMP" "$FILE"
docker compose exec -T postgres rm -f "$CONTAINER_TMP"

# #934: the attachments' files, in a tar beside the dump (after it, so the tar
# holds every file the dump names). The running server has the volume; the tar
# streams straight out of it (its /tmp is a small in-memory mount, and a bash
# redirect keeps the bytes as they are), to a .part file renamed once complete.
TAR="${FILE%.dump}.attachments.tar"
TAR_PART="$TAR.part"
RESTORE_ARGS="\"$FILE\""
if [ -n "$(docker compose ps --status running -q server)" ] &&
    docker compose exec -T server tar -cf - -C /data/attachments --exclude=./.tmp --exclude=./.orphaned . > "$TAR_PART" &&
    mv "$TAR_PART" "$TAR"; then
    RESTORE_ARGS="$RESTORE_ARGS \"$TAR\""
    echo "Attachments: $TAR"
else
    rm -f "$TAR_PART"
    echo "WARNING: the attachments were not backed up (is the server running?); the database backup is fine." >&2
fi

SIZE=$(du -h "$FILE" | cut -f1)
echo "Done ($SIZE). Restore with: ./restore.sh $RESTORE_ARGS"
