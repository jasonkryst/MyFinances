#!/usr/bin/env bash
# Download the stack's third-party images (Postgres, and Mailpit where a job adds
# it) before the stack starts. Docker Hub sometimes refuses downloads for a
# minute or two, so a failure is retried with growing waits, 4 minutes in all
# (#876). The app's own images are skipped: CI loads them from its artifact.
set -u

for wait in 10 20 40 70 100 0; do
    docker compose pull --ignore-buildable --policy missing && exit 0
    [ "$wait" = 0 ] && break
    echo "::warning::Image download failed; trying again in $wait s"
    sleep "$wait"
done
echo "::error::Could not download the stack's images after 4 minutes of retries"
exit 1
