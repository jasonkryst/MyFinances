#!/usr/bin/env sh
# Replaces the whole database with a dump, all or nothing. restore.sh and
# restore.ps1 copy it into the postgres container and run it there; it is also in
# the backup image (DEPLOYMENT.md, "Undoing an update"). Stop the server first.
#
#   sh restore-dump.sh <dump file inside the container>
#
# The schema is dropped, not cleaned with pg_restore --clean: that drops only what
# the dump holds, so a table a newer version had added kept an older backup from
# restoring (#897). The dump is turned into SQL first, so a cut-off file fails
# before the database is touched, then everything runs as one transaction.
set -eu

DUMP="$1"
WORK="${TMPDIR:-/tmp}/$(basename "$DUMP").restore"
trap 'rm -f "$WORK"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# In the backup container Postgres is another host and needs the password.
if [ ! -S /var/run/postgresql/.s.PGSQL.5432 ]; then
    PGPASSWORD=$(printf '%s' "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is not set}" | tr -d '\r\n')
    export PGPASSWORD PGHOST=postgres
fi

{
    echo "SET client_min_messages = warning;" # no list of every dropped table
    # A dump taken since #911 gives its tables to myfinances_app, a role the
    # server creates at start. Restoring onto a fresh volume before the server
    # ever ran would fail on it, so make it here (without a password; the
    # server sets one at its next start).
    echo "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'myfinances_app') THEN CREATE ROLE myfinances_app NOLOGIN; END IF; END \$\$;"
    echo "DROP SCHEMA public CASCADE;"
    echo "CREATE SCHEMA public AUTHORIZATION pg_database_owner;"
    echo "GRANT USAGE ON SCHEMA public TO PUBLIC;"
    echo "COMMENT ON SCHEMA public IS 'standard public schema';"
    pg_restore --exit-on-error -f - "$DUMP" && echo "-- complete"
} > "$WORK"
[ "$(tail -n 1 "$WORK")" = "-- complete" ] || { echo "ERROR: $DUMP cannot be read to the end." >&2; exit 1; }

psql -XqU myfinances -d myfinances -v ON_ERROR_STOP=1 --single-transaction -f "$WORK" > /dev/null
