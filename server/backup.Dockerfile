# Image for the docker-compose `backup` service: postgres:16-alpine (pg_dump,
# pg_restore, busybox crond) plus the backup scripts.
#
# The scripts used to be bind-mounted from ./server/scripts. That works with
# `docker compose up` in a checkout, but not in a Portainer Repository stack:
# Portainer resolves the relative path inside its own copy of the repository,
# the Docker daemon does not find that path on the host and mounts an empty
# directory instead, and `sh` on a directory exits 0 without a word, so the
# container restarted forever and never turned healthy. Copied into the image,
# they need nothing from the host.
#
# Keep the tag equal to the `postgres` service's image in docker-compose.yml:
# pg_dump must be at least the server's major version
# (tests/features/test_backup_service.py checks it). The build context is the
# repo root, like server/Dockerfile.
FROM postgres:16-alpine
COPY server/scripts/backup-entrypoint.sh server/scripts/docker-backup.sh server/scripts/backup-healthcheck.sh server/scripts/pre-update-backup.sh server/scripts/db-version.sh server/scripts/restore-dump.sh /usr/local/bin/
# The version pre-update-backup.sh compares the database with (#897).
COPY src/utils.js /tmp/utils.js
RUN sed -n "s/^export const APP_VERSION = '\([0-9.]*\)'.*/\1/p" /tmp/utils.js > /etc/myfinances-version \
    && grep -qxE '[0-9]+\.[0-9]+\.[0-9]+' /etc/myfinances-version && rm /tmp/utils.js
# The same check as docker-compose.yml's (which takes precedence there), so the
# image is judged by its backups when run on its own too.
HEALTHCHECK --interval=60s --timeout=30s --start-period=10m --retries=3 \
    CMD ["sh", "/usr/local/bin/backup-healthcheck.sh"]
ENTRYPOINT ["sh", "/usr/local/bin/backup-entrypoint.sh"]
