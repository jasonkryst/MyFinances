#!/usr/bin/env sh
# Prints the app version this database last ran on (#897): X.Y.Z, "unknown" (it
# predates the app_versions table, 8.33.0) or "empty" (a new install: no tables).
# Fails when the database can't be read.
set -eu

PGPASSWORD=$(printf '%s' "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is not set}" | tr -d '\r\n')
export PGPASSWORD
query() { psql -h postgres -U myfinances -d myfinances -v ON_ERROR_STOP=1 -XtAc "$1"; }

TABLES=$(query "SELECT (to_regclass('public.users') IS NOT NULL)::int || ' ' || (to_regclass('public.app_versions') IS NOT NULL)::int")
case "$TABLES" in
    "0 "*) echo empty; exit 0 ;;
    "1 0") echo unknown; exit 0 ;;
esac
VERSION=$(query "SELECT version FROM app_versions ORDER BY id DESC LIMIT 1")
# It becomes part of a file name: accept nothing but a version number.
if printf '%s' "$VERSION" | grep -qxE '[0-9]+\.[0-9]+\.[0-9]+'; then echo "$VERSION"; else echo unknown; fi
