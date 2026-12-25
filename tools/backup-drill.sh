#!/usr/bin/env bash
# Restore drill (design 2026-12-10, part A). Proves that a real backup of real
# data restores with every row intact, and that a bad restore changes nothing.
#
# Runs against an already-started stack (CI: .github/actions/start-stack; the
# test user exists) in the compose project of the environment: the default
# one, or COMPOSE_PROJECT_NAME/COMPOSE_FILE (tools/ci-local). It WIPES that
# stack's database: never point it at a stack holding real data.
#
#   bash tools/backup-drill.sh
#
# HTTP goes through tools/backup-drill/client.mjs inside the server container,
# so the stack needs no published port.
set -euo pipefail
export MSYS_NO_PATHCONV=1

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export TEST_EMAIL="${TEST_EMAIL:-testuser@example.com}"
export TEST_PASSWORD="${TEST_PASSWORD:-ci-Test-Passphrase-2026!}"
TMP="$(mktemp -d)"
# Review focus: a dump path with a space in it.
DUMPS="$TMP/dir with space"
mkdir -p "$DUMPS"
trap 'rm -rf "$TMP"' EXIT

step() { echo; echo "=== backup drill: $*"; }
fail() {
    echo "::error::backup drill failed: $*"
    docker compose ps -a || true
    docker compose logs --no-color --tail 60 backup server postgres || true
    exit 1
}
# A host path docker.exe understands (Git Bash on Windows; no-op elsewhere).
hostpath() { if command -v cygpath > /dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }

client() {
    docker compose exec -T -e "DRILL_CMD=$1" -e "DRILL_SEED=${2:-}" -e "DRILL_ATTACHMENT=${ATT_ID:-}" -e TEST_EMAIL -e TEST_PASSWORD \
        server node --input-type=module - < "$ROOT/tools/backup-drill/client.mjs"
}

health() { docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$(docker compose ps -q "$1")" 2> /dev/null || echo missing; }

wait_healthy() {  # SERVICE SECONDS
    local i
    for i in $(seq 1 $(( $2 / 5 ))); do
        [ "$(health "$1")" = healthy ] && return 0
        sleep 5
    done
    fail "$1 is not healthy after $2 s (status: $(health "$1"))"
}

# Row count of every table in the public schema, pgmigrations included, so a
# table added later is covered without editing this script.
counts() {
    docker compose exec -T postgres psql -U myfinances -d myfinances -tA -F ' ' -c "
        select table_name,
               (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text
        from information_schema.tables
        where table_schema = 'public' and table_type = 'BASE TABLE'
        order by 1"
}

same_counts() {  # BEFORE_FILE LABEL
    counts > "$TMP/now.txt"
    if ! diff -u "$1" "$TMP/now.txt"; then
        fail "$2: row counts differ (above)"
    fi
    echo "$2: all $(wc -l < "$1") tables match"
}

# #911: the server connects as myfinances_app, which is no superuser and owns
# every table, pgmigrations included (a restored dump keeps that, and the
# server hands over anything that isn't at its next start).
app_role_check() {  # LABEL
    local out
    client signin-check || fail "$1: sign-in failed"  # so the server holds a pooled connection now
    out="$(docker compose exec -T postgres psql -U myfinances -d myfinances -tA -F ' ' -c "
        select (select string_agg(distinct usename, ',') from pg_stat_activity
                 where datname = 'myfinances' and backend_type = 'client backend' and pid <> pg_backend_pid()),
               (select rolsuper from pg_roles where rolname = 'myfinances_app'),
               (select count(*) from pg_tables where schemaname = 'public' and tableowner <> 'myfinances_app')" | tr -d '\r')"
    [ "$out" = "myfinances_app f 0" ] || fail "$1: expected the server as myfinances_app (not superuser, owning every table), got: $out"
    # The superuser password is gone from the server process's environment.
    out="$(docker compose exec -T server sh -c "tr '\\0' '\\n' < /proc/1/environ | grep -c '^POSTGRES_PASSWORD=' || true" | tr -d '\r')"
    [ "$out" = 0 ] || fail "$1: the server process still has POSTGRES_PASSWORD"
    echo "$1: the server uses myfinances_app, which owns every table, and holds no superuser password"
}

healthcheck() { docker compose exec -T "$@" backup sh /usr/local/bin/backup-healthcheck.sh; }

newest_dump() { docker compose exec -T backup sh -c 'ls -t /backups/myfinances-*.dump | head -n 1' | tr -d '\r'; }

# #934: the attachments' files, in a tar beside each dump with the same name.
take_dump() {  # HOST_FILE (the .attachments.tar goes beside it)
    local newest
    docker compose run --rm --no-deps -T backup sh /usr/local/bin/docker-backup.sh > /dev/null || fail "docker-backup.sh failed"
    newest="$(newest_dump)"
    docker compose cp "backup:$newest" "$(hostpath "$1")" || fail "could not copy the dump out"
    docker compose cp "backup:${newest%.dump}.attachments.tar" "$(hostpath "${1%.dump}.attachments.tar")" || fail "no attachments tar beside $newest"
}

attachment_is() {  # EXPECTED LABEL: the drill's attachment downloads as EXPECTED (a sha256, or "status 410")
    local got
    got="$(client fetch-attachment | tr -d '\r')" || fail "$2: could not fetch the attachment"
    [ "$got" = "$1" ] || fail "$2: the attachment gave '$got', expected '$1'"
    echo "$2: the attachment gives $1"
}

# ---------------------------------------------------------------------------
step "1. the backup container is healthy (start-up backup), then seed"
wait_healthy backup 600
client seed "$(cat "$ROOT/tools/backup-drill/seed.json")" || fail "seeding through the API failed"
read -r ATT_ID ATT_SHA < <(client attach | tr -d '\r') || fail "attaching a file failed"
[ -n "${ATT_SHA:-}" ] || fail "attaching a file printed nothing"
attachment_is "$ATT_SHA" "after attaching"

# Before the counts: its sign-in adds a session.
app_role_check "after start-up"

step "2. record every table's row count"
counts > "$TMP/before.txt"
grep -q '^accounts 2$' "$TMP/before.txt" || fail "seed did not create 2 accounts: $(cat "$TMP/before.txt")"
cat "$TMP/before.txt"

step "3. dump with the backup service's own script"
take_dump "$DUMPS/drill.dump"
echo "dump: $(wc -c < "$DUMPS/drill.dump") bytes, attachments: $(wc -c < "$DUMPS/drill.attachments.tar") bytes"
tar -tf "$DUMPS/drill.attachments.tar" | grep -q '\.png$' || fail "the attachments tar holds no PNG: $(tar -tf "$DUMPS/drill.attachments.tar")"

step "4. healthcheck cases"
healthcheck > /dev/null || fail "healthcheck: unhealthy after a fresh dump"
healthcheck -e "BACKUP_MAX_AGE_HOURS=$(printf '26\r')" > /dev/null || fail "healthcheck: a CR in BACKUP_MAX_AGE_HOURS broke it"
docker compose exec -T backup touch /backups/myfinances-99999999-999999.dump.partial
healthcheck > /dev/null || fail "healthcheck: a newer .dump.partial made it unhealthy"
docker compose exec -T backup rm -f /backups/myfinances-99999999-999999.dump.partial
NEWEST="$(newest_dump)"
# Every dump, not just the newest: an older one would become the newest.
docker compose exec -T backup sh -c 'touch -d "@$(( $(date +%s) - 2*86400 ))" /backups/myfinances-*.dump'
if healthcheck; then fail "healthcheck: healthy with only 2-day-old backups"; fi
docker compose exec -T backup sh -c "head -c 2000 '$NEWEST' > /backups/myfinances-99999999-999998.dump"
if healthcheck; then fail "healthcheck: healthy with a cut-off newest backup"; fi
docker compose exec -T backup rm -f /backups/myfinances-99999999-999998.dump
docker compose run --rm --no-deps -T backup sh /usr/local/bin/docker-backup.sh > /dev/null
healthcheck > /dev/null || fail "healthcheck: not healthy again after a new dump"
echo "healthcheck: fresh, CR value, newer .partial, old, cut-off and recovery all behave"

step "5. wipe the database and the attachments (a restore with postgres down is refused first)"
volume_at() { docker inspect -f "{{range .Mounts}}{{if eq .Type \"volume\"}}{{if eq .Destination \"$2\"}}{{.Name}}{{end}}{{end}}{{end}}" "$(docker compose ps -q "$1")"; }
PG_VOLUME="$(volume_at postgres /var/lib/postgresql/data)"
[ -n "$PG_VOLUME" ] || fail "could not find the postgres volume"
ATT_VOLUME="$(volume_at server /data/attachments)"
[ -n "$ATT_VOLUME" ] || fail "could not find the attachments volume"
docker compose stop server postgres > /dev/null
if out="$("$ROOT/restore.sh" --yes "$DUMPS/drill.dump" 2>&1)"; then fail "restore.sh ran with postgres down"; fi
echo "$out" | grep -q 'postgres is not running' || fail "restore.sh with postgres down said: $out"
docker compose rm -f postgres > /dev/null
docker volume rm "$PG_VOLUME" > /dev/null
# The backup containers mount the attachments too (read-only): all three go
# first, the pre-update one included (it has exited, but its container stays).
docker compose rm -sf server backup pre-update-backup > /dev/null
docker volume rm "$ATT_VOLUME" > /dev/null || fail "could not remove the attachments volume"
docker compose up -d --no-build --no-deps postgres > /dev/null
wait_healthy postgres 120
[ "$(counts | wc -l)" = 0 ] || fail "the new database is not empty"

step "6. restore with restore.sh, the database and the attachments"
"$ROOT/restore.sh" --yes "$DUMPS/drill.dump" "$DUMPS/drill.attachments.tar" || fail "restore.sh failed on a good dump"

step "7. every table's row count matches"
same_counts "$TMP/before.txt" "restored"

step "8. the server starts on the restored database and the user signs in"
docker compose up -d --no-build server backup > /dev/null
wait_healthy server 120
client signin-check || fail "sign-in on the restored database failed"
app_role_check "after the restore"
attachment_is "$ATT_SHA" "after the restore"

step "8b. a restore without the tar keeps the files there are, and says so"
docker compose exec -T server sh -c 'rm -rf /data/attachments/*'
out="$("$ROOT/restore.sh" --yes "$DUMPS/drill.dump" 2>&1)" || { echo "$out"; fail "restore.sh without a tar failed"; }
echo "$out" | grep -q 'attachments were not restored' || fail "restore.sh without a tar did not warn: $out"
wait_healthy server 120
attachment_is "status 410" "a row without its file"
"$ROOT/restore.sh" --yes "$DUMPS/drill.dump" "$DUMPS/drill.attachments.tar" > /dev/null || fail "restoring the files again failed"
wait_healthy server 120
attachment_is "$ATT_SHA" "with the files back"
if "$ROOT/restore.sh" --yes "$DUMPS/drill.dump" "$DUMPS/drill.dump" > /dev/null 2>&1; then fail "restore.sh took a dump as the attachments tar"; fi
attachment_is "$ATT_SHA" "after a refused tar"

step "9. a cut-off dump is refused or rolled back; nothing changes"
counts > "$TMP/before9.txt"
size=$(wc -c < "$DUMPS/drill.dump")
head -c $(( size / 2 )) "$DUMPS/drill.dump" > "$DUMPS/cut.dump"
if "$ROOT/restore.sh" --yes "$DUMPS/cut.dump"; then fail "restore.sh succeeded with a cut-off dump"; fi
same_counts "$TMP/before9.txt" "after the cut-off dump"
wait_healthy server 120
client signin-check || fail "sign-in after the cut-off dump failed"

step "10. a dump that fails part-way is rolled back; nothing changes"
# Everything is dropped first; then ALTER TABLE ... OWNER TO a role that no
# longer exists fails, after the drops: only one transaction can undo them.
docker compose cp "$(hostpath "$DUMPS/drill.dump")" postgres:/tmp/drill-good.dump
docker compose exec -T postgres sh -ec '
    psql -q -U myfinances -d myfinances -c "create database drillbad"
    pg_restore -U myfinances -d drillbad /tmp/drill-good.dump
    psql -q -U myfinances -d drillbad -c "create role drill_ghost" \
        -c "create table zz_late (x int)" -c "alter table zz_late owner to drill_ghost"
    pg_dump -U myfinances -d drillbad -Fc -f /tmp/drill-bad.dump
    psql -q -U myfinances -d myfinances -c "drop database drillbad" -c "drop role drill_ghost"
    rm -f /tmp/drill-good.dump' || fail "could not build the failing dump"
docker compose cp postgres:/tmp/drill-bad.dump "$(hostpath "$DUMPS/bad.dump")"
docker compose exec -T postgres rm -f /tmp/drill-bad.dump
counts > "$TMP/before10.txt"
if out="$("$ROOT/restore.sh" --yes "$DUMPS/bad.dump" 2>&1)"; then echo "$out"; fail "restore.sh succeeded with a dump that fails part-way"; fi
echo "$out" | tail -n 5
echo "$out" | grep -q 'drill_ghost' || fail "the restore failed for another reason than the planted one"
echo "$out" | grep -q 'database is unchanged' || fail "restore.sh did not say the database is unchanged"
same_counts "$TMP/before10.txt" "after the part-way failure"
wait_healthy server 120
client signin-check || fail "sign-in after the part-way failure failed"

step "11. an older backup restores over a newer version's database"
# A table a newer version added, linked to users, is not in the dump (#897).
sql() { docker compose exec -T postgres psql -U myfinances -d myfinances -v ON_ERROR_STOP=1 -qtAc "$1" | tr -d '\r'; }
sql "create table zz_newer as select id as user_id from users"
sql "alter table zz_newer add foreign key (user_id) references users (id)"
"$ROOT/restore.sh" --yes "$DUMPS/drill.dump" || fail "an older backup did not restore over a newer database"
same_counts "$TMP/before.txt" "after going back"
wait_healthy server 120
client signin-check || fail "sign-in after going back failed"
# The same script from the backup image, for a host without a checkout.
docker compose stop server > /dev/null
docker compose cp "$(hostpath "$DUMPS/drill.dump")" backup:/backups/drill-restore.tmp
docker compose exec -T backup sh /usr/local/bin/restore-dump.sh /backups/drill-restore.tmp || fail "restore-dump.sh failed in the backup container"
docker compose exec -T backup rm -f /backups/drill-restore.tmp
same_counts "$TMP/before.txt" "restored from the backup container"

step "12. a backup before an update, and only then"
NEW="$(docker compose exec -T backup cat /etc/myfinances-version | tr -d '\r')"
pre_update() { docker compose run --rm --no-deps -T "$@" pre-update-backup 2>&1; }
pre_dumps() { docker compose exec -T backup sh -c 'ls /backups | grep -- "-before-v" | grep -c "\.dump$" || true' | tr -d '\r'; }
# Every tar from before an update has its dump: retention removes both.
pre_tars_match() { docker compose exec -T backup sh -c 'for t in /backups/*-before-v*.attachments.tar; do [ -e "$t" ] || continue; [ -e "${t%.attachments.tar}.dump" ] || { echo "$t"; exit 1; }; done' || fail "a pre-update tar outlived its dump"; }
docker compose exec -T backup sh -c 'rm -f /backups/*-before-v*'
[ "$(sql "select version from app_versions order by id desc limit 1")" = "$NEW" ] || fail "the server did not record v$NEW"
[[ "$(newest_dump)" == *"-v$NEW.dump" ]] || fail "an ordinary backup is not named after v$NEW: $(newest_dump)"
out="$(pre_update)" || fail "pre-update step failed without an update: $out"
[ "$(pre_dumps)" = 0 ] || fail "a restart without an update took a backup: $out"

sql "insert into app_versions (version) values ('0.0.1')"
out="$(pre_update)" || fail "the pre-update backup failed: $out"
[[ "$(newest_dump)" == *"-v0.0.1-before-v$NEW.dump" ]] || fail "the pre-update backup has the wrong name: $(newest_dump)"

docker compose exec -T backup sh -c 'for d in 10 20 30; do touch -d "@$(( $(date +%s) - d*86400 ))" "/backups/myfinances-old$d-unknown-before-v0.0.1.dump"; done'
docker compose run --rm --no-deps -T backup sh /usr/local/bin/docker-backup.sh > /dev/null
[ "$(pre_dumps)" = 4 ] || fail "the nightly clean-up removed a pre-update backup ($(pre_dumps) left)"
out="$(pre_update -e PRE_UPDATE_BACKUPS_KEPT=2)" || fail "the pre-update backup failed: $out"
[ "$(pre_dumps)" = 2 ] || fail "PRE_UPDATE_BACKUPS_KEPT=2 kept $(pre_dumps)"
pre_tars_match
docker compose exec -T backup sh -c 'ls /backups | grep -q old' && fail "the oldest pre-update backups were kept"

if out="$(pre_update -e BACKUP_DIR=/proc/nowhere)"; then fail "a failed backup did not stop the update"; fi
echo "$out" | grep -q 'the database was not changed' || fail "a failed backup said: $out"
# The server itself must not start: make the step fail for real.
sql "alter table app_versions rename version to version_x"
docker compose rm -sf server > /dev/null 2>&1
if docker compose up -d --no-build server > /dev/null 2>&1; then fail "the server started after a failed pre-update step"; fi
[ -z "$(docker compose ps --status running -q server)" ] || fail "the server is running after a failed pre-update step"
out="$(pre_update -e PRE_UPDATE_BACKUP=false)" || fail "PRE_UPDATE_BACKUP=false did not skip the backup: $out"
sql "alter table app_versions rename version_x to version"
docker compose up -d --no-build server > /dev/null 2>&1 || fail "the server did not start again"
wait_healthy server 120
[ "$(sql "select version from app_versions order by id desc limit 1")" = "$NEW" ] || fail "the update to v$NEW was not recorded"
echo "pre-update backup: no update, update, retention, failure, skip and recovery all behave"

echo
echo "backup drill OK"
