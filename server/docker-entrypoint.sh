#!/bin/sh
set -e

# Since 8.0.0 the database password is the POSTGRES_PASSWORD environment
# variable (the Docker secret file is no longer read). An explicit DATABASE_URL
# (local dev, test containers) wins. The password is percent-encoded so @, :
# and / can't break the URL, and a trailing CR/LF (a .env saved on Windows) is
# dropped, as initdb drops it when it sets the password (#656).
if [ -z "${DATABASE_URL:-}" ]; then
    if [ -z "${POSTGRES_PASSWORD:-}" ]; then
        echo "ERROR: POSTGRES_PASSWORD is not set (and DATABASE_URL isn't either). Since 8.0.0 the database password is the POSTGRES_PASSWORD environment variable; see DEPLOYMENT.md." >&2
        exit 1
    fi
    PG_PASS_ENC=$(node -e 'process.stdout.write(encodeURIComponent(process.env.POSTGRES_PASSWORD.replace(/[\r\n]+$/, "")))')
    export DATABASE_URL="postgres://myfinances:${PG_PASS_ENC}@postgres:5432/myfinances"

    # #911: the server doesn't use that superuser. ensure-app-role.js creates
    # the unprivileged myfinances_app role (password derived from
    # POSTGRES_PASSWORD), hands it the app's tables and prints its URL. Then
    # the superuser password leaves this process's environment, so the server
    # never holds it. DB_APP_ROLE=false keeps the old behaviour, as a way back.
    if [ "${DB_APP_ROLE:-true}" != "false" ]; then
        APP_DATABASE_URL=$(ADMIN_DATABASE_URL="$DATABASE_URL" node scripts/ensure-app-role.js) || {
            echo "ERROR: could not set up the myfinances_app database role (#911); see the message above. DB_APP_ROLE=false starts the server as the database superuser instead." >&2
            exit 1
        }
        export DATABASE_URL="$APP_DATABASE_URL"
        unset POSTGRES_PASSWORD APP_DATABASE_URL
    fi
fi

# SMTP is optional; email stays off until SMTP_HOST is set
# (server/src/email/transport.js's isEmailConfigured()). Since 8.0.0 the
# password comes only from the SMTP_PASSWORD environment variable. Warn when
# a mail-server user is set without one, so failed sign-ins to the mail
# server are explained in the log.
if [ -n "${SMTP_HOST:-}" ] && [ -n "${SMTP_USER:-}" ] && [ -z "${SMTP_PASSWORD:-}" ]; then
    echo "WARNING: SMTP_HOST and SMTP_USER are set but SMTP_PASSWORD is empty, so the mail server will likely reject sign-in. Set SMTP_PASSWORD (.env or your stack variables); see DEPLOYMENT.md, Email Notifications." >&2
fi

exec "$@"