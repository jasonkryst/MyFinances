# Image for the docker-compose `backup` service: postgres:16-alpine (pg_dump,
# pg_restore, busybox crond) plus the three backup scripts.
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
COPY server/scripts/backup-entrypoint.sh server/scripts/docker-backup.sh server/scripts/backup-healthcheck.sh /usr/local/bin/
