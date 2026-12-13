#!/usr/bin/env sh
# Entrypoint for the docker-compose `backup` service (#159, #656).
#
# No arguments: install the crontab from BACKUP_SCHEDULE and run crond in the
# foreground (PID 1). Each run's output goes to PID 1's stdout, so
# `docker logs myfinances-backup` shows it.
#
# With arguments: run them instead, so a one-off backup is
#   docker compose run --rm --no-deps backup sh /usr/local/bin/docker-backup.sh
#
# The backup scripts are copied into the image (server/backup.Dockerfile) and
# always run through `sh`, so their file mode never matters. Keep this file
# LF-only (.gitattributes: *.sh eol=lf).
set -eu

if [ "$#" -gt 0 ]; then
    exec "$@"
fi

SCHEDULE="${BACKUP_SCHEDULE:-0 2 * * *}"
echo "$SCHEDULE sh /usr/local/bin/docker-backup.sh > /proc/1/fd/1 2>&1" > /etc/crontabs/root
echo "Backup schedule: $SCHEDULE ${TZ:-UTC}, now $(date '+%Y-%m-%d %H:%M %Z') (keeping ${BACKUP_RETENTION_DAYS:-7} days of dumps in /backups)"

# The healthcheck (backup-healthcheck.sh) falls back to 26 hours for a value
# that is not a whole number; say so here, where the log shows it.
AGE=$(printf '%s' "${BACKUP_MAX_AGE_HOURS:-26}" | tr -d '\r\n')
case "$AGE" in
    ''|*[!0-9]*|0) echo "WARNING: BACKUP_MAX_AGE_HOURS='$AGE' is not a whole number of hours; the healthcheck uses 26" ;;
    *) echo "Healthy while the newest backup is under $AGE hours old" ;;
esac

# BACKUP_ON_START (default true): take a dump now, so a fresh install has a
# backup (and a healthy container, see backup-healthcheck.sh) without waiting
# for the first scheduled run. It waits until the server answers /health: the
# server listens only after its migrations finish, so the dump never holds a
# half-migrated schema nor slows an upgrade's migrations with its locks. After
# 10 minutes it dumps anyway (a broken server never stops backups). It runs in
# the background so crond starts now, and a failure is logged without
# stopping the container. It is started from a subshell that exits at once,
# so it is orphaned and adopted by PID 1, tini (compose `init: true`), which
# reaps it when it ends. A direct child would stay a child of this shell,
# which becomes crond below, and crond never reaps it (a zombie).
case "$(printf '%s' "${BACKUP_ON_START:-true}" | tr -d '\r\n' | tr 'A-Z' 'a-z')" in
    false|0|no|off) echo "BACKUP_ON_START is off: no start-up backup" ;;
    *)
        (
            (
                i=0
                until wget -q -T 5 -O /dev/null http://server:4000/health 2> /dev/null; do
                    i=$((i + 1))
                    if [ "$i" -ge 120 ]; then
                        echo "Start-up backup: the server did not answer /health within 10 minutes; dumping anyway"
                        break
                    fi
                    sleep 5
                done
                echo "Start-up backup (BACKUP_ON_START)"
                sh /usr/local/bin/docker-backup.sh || echo "Start-up backup FAILED; the healthcheck reports it until a backup succeeds"
            ) &
        )
        ;;
esac

exec crond -f -l 2
