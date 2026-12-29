# Deployment Guide - MyFinances

This guide covers deployment options and security configurations for MyFinances.

**Last Updated**: August 31, 2026 | **CSP Status**: Enhanced - 'unsafe-inline' removed

## Quick Start - Local Development

Since 7.0.0, MyFinances stores everything in its own PostgreSQL server, so a plain
static file server (such as `python -m http.server`) is no longer enough: the app
needs the API at `/api` and `/auth`. Run the Docker stack (nginx + Node.js API +
PostgreSQL) instead:

```bash
./setup.sh            # first time only (Windows: .\setup.ps1): secrets, migrations, admin user
docker compose up -d  # pulls the release images, http://localhost:32900
```

`docker-compose.yml` builds nothing: it names the published images
(`jasonkryst/myfinances`, `jasonkryst/myfinances-server`, `jasonkryst/myfinances-backup`,
also on `ghcr.io/jasonkryst/`) at the release version, which changes with each release.
To build and run a checkout instead (development), add `docker-compose.build.yml`:
`docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`, or set
`COMPOSE_FILE=docker-compose.yml:docker-compose.build.yml` in `.env`.

For frontend work, add the dev override. It bind-mounts `index.html`, `guide.html`,
`src/`, the stylesheets, `sw.js`, `manifest.json` and `icons/` into the nginx
container read-only, so an edit needs only a browser refresh instead of an image
rebuild:

```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml -f docker-compose.dev.yml up -d --build
```

See [PostgreSQL Server Setup](#postgresql-server-setup-required) below for what
`setup.sh` does.

## Production Deployment

### Recommended Architecture
```
Internet ← HTTPS → TLS proxy (Nginx/Caddy/Traefik/Cloudflare Tunnel)
                     ↓ HTTP
                   MyFinances stack (docker compose, port 32900)
                     ├─ myfinances  — nginx: static frontend, security headers, CSP,
                     │                proxies /api/, /auth/ and /calendar.ics to ↓
                     ├─ server      — Node.js + Express API (auth, sessions, CSRF)
                     └─ postgres    — PostgreSQL 16 (the only data store)
```

> **The Nginx and Apache configurations below serve static files only.** On their
> own they cannot run MyFinances 7.0 or later, which needs the API. Use them as a
> reference for security headers and caching, and put your TLS proxy in front of
> the Docker stack (forward every path to it) rather than serving the files
> directly.

### Nginx Configuration

**File: `/etc/nginx/sites-available/myfinances`**

```nginx
server {
    listen 80;
    server_name your-domain.com;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name your-domain.com;

    # SSL Configuration
    ssl_certificate /path/to/certificate.crt;
    ssl_certificate_key /path/to/private.key;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    # Security Headers
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "geolocation=(), microphone=(), camera=()" always;

    # Content Security Policy (already in HTML meta tag, but can also set via header)
    add_header Content-Security-Policy "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" always;

    # MyFinances uses stable filenames for its app shell. Require
    # revalidation so browsers receive a new release immediately.
    location = /index.html {
        add_header Cache-Control "no-cache, must-revalidate";
    }

    location = /manifest.json {
        add_header Cache-Control "no-cache, must-revalidate";
    }

    location = /sw.js {
        add_header Cache-Control "no-cache, must-revalidate";
    }

    location ~* \.(js|css)$ {
        add_header Cache-Control "no-cache, must-revalidate";
    }

    # Stable images and fonts may still be cached aggressively.
    location ~* \.(png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ {
        expires 1y;
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    # Root directory
    root /var/www/myfinances;
    index index.html;

    # Single Page Application routing
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Deny access to hidden files
    location ~ /\. {
        deny all;
    }

    # Deny access to test files
    location ~ /(tests|tests/*)$ {
        deny all;
    }
}
```

> **Release caching:** MyFinances app-shell filenames (`index.html`, `manifest.json`, `sw.js`, CSS, and JavaScript) are stable rather than content-hashed. Serve them with `Cache-Control: no-cache, must-revalidate`, never `immutable`; otherwise Chrome may keep a prior release for up to a year. Images and fonts can remain immutable. See the checked-in `nginx.conf` for the exact policy.

### Apache Configuration

**File: `.htaccess`**

```apache
# Enable mod_headers
<IfModule mod_headers.c>
    # Security Headers
    Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains; preload"
    Header always set X-Content-Type-Options "nosniff"
    Header always set X-Frame-Options "DENY"
    Header always set X-XSS-Protection "1; mode=block"
    Header always set Referrer-Policy "strict-origin-when-cross-origin"
    Header always set Permissions-Policy "geolocation=(), microphone=(), camera=()"
    
    # Content Security Policy (matches HTML meta tag, no 'unsafe-inline')
    Header always set Content-Security-Policy "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
</IfModule>

# Enable GZIP Compression
<IfModule mod_deflate.c>
    AddOutputFilterByType DEFLATE text/html text/plain text/xml text/css text/javascript application/javascript application/json
</IfModule>

# Cache Control
<IfModule mod_expires.c>
    ExpiresActive On
    ExpiresByType text/html "access 1 hour"
    ExpiresByType text/css "access 1 year"
    ExpiresByType text/javascript "access 1 year"
    ExpiresByType application/javascript "access 1 year"
    ExpiresByType image/png "access 1 year"
    ExpiresByType image/jpeg "access 1 year"
    ExpiresByType image/svg+xml "access 1 year"
</IfModule>

# Deny access to hidden files
<FilesMatch "^\.|^tests">
    <IfModule mod_authz_core.c>
        Require all denied
    </IfModule>
</FilesMatch>

# Single Page Application routing
<IfModule mod_rewrite.c>
    RewriteEngine On
    RewriteBase /
    RewriteRule ^index\.html$ - [L]
    RewriteCond %{REQUEST_FILENAME} !-f
    RewriteCond %{REQUEST_FILENAME} !-d
    RewriteRule . /index.html [L]
</IfModule>
```

### Docker Deployment

The repository ships with production-ready Docker files. The image is built on `nginx:1.29-alpine` and runs as the non-root `nginx` user.

**Files provided:**
- `Dockerfile` — multi-stage-ready build; copies `index.html`, `styles.css`, `styles-pages.css`, `styles-csp-classes.css`, `guide.html`, `guide.css`, `manifest.json`, `sw.js`, `env-config.js`, `src/`, and `icons/` (PWA support, #75), plus `docker-entrypoint.d/40-ga-env-config.sh` (optional Google Analytics, #131)
- `nginx.conf` — custom nginx config with security headers, revalidation for stable app-shell files, and 1-year immutable caching only for images/fonts
- `docker-compose.yml` — hardened Compose config (read-only filesystem, dropped capabilities)
- `.dockerignore` — excludes tests, docs, Python cache, and editor files from the build context

> `docker build -t myfinances .` builds only the frontend (nginx) image. Running it
> alone gives the "Can't reach your server" screen, because the API and database
> are separate services. Always run the full stack with Docker Compose.

**Build and run with Docker Compose:**

```bash
# Start (detached)
docker compose up -d

# View logs
docker compose logs -f

# Stop and remove containers (add -v only if you want to DELETE the database volume)
docker compose down
```

Access at: `http://localhost:32900`

**Security hardening applied in `docker-compose.yml`:**
- `read_only: true` — container filesystem is read-only
- `tmpfs` mounts for `/tmp`, `/var/cache/nginx`, `/var/run`
- `no-new-privileges:true` — prevents privilege escalation
- `cap_drop: ALL` with only `CHOWN`, `SETUID`, `SETGID`, `NET_BIND_SERVICE` re-added
- Built-in healthcheck via `wget`

The `server` and `postgres` services are hardened the same way (#757), each keeping only what it needs:
- `server`: `no-new-privileges:true`, `cap_drop: ALL` (nothing added back), `read_only: true` with a `/tmp` tmpfs
- `postgres`: `no-new-privileges:true`, `cap_drop: ALL` with `CHOWN`, `SETUID`, `SETGID`, `FOWNER`, `DAC_OVERRIDE` re-added (the official entrypoint needs them to prepare the data volume and drop to the postgres user); not read-only, because Postgres writes its socket and lock files outside the data volume

### Google Analytics (Optional)

MyFinances ships with no analytics of any kind by default. If you want to see
usage of your own self-hosted instance, set `GA_MEASUREMENT_ID` (your GA4
measurement id, e.g. `G-XXXXXXXXXX`) in `.env` before `docker compose up -d`:

```sh
# .env
GA_MEASUREMENT_ID=G-XXXXXXXXXX
```

A script that runs automatically at container startup writes that id into
`env-config.js`, which the app loads before deciding whether to inject
`gtag.js`. Leaving the variable unset (the default) keeps analytics off —
nothing is loaded or contacted, and the Content Security Policy trusts no
Google origin. When you set it, the same startup script makes the bundled nginx
add `https://www.googletagmanager.com` (script-src) and
`https://www.google-analytics.com` (connect-src) to the CSP, both in the HTTP
header and in `index.html`'s meta tag, so no other file needs to change. An id
with unexpected characters is ignored and adds nothing.

This only applies to the Docker deployment above. If you serve the frontend
files some other way, hand-write an `env-config.js` containing
`window.__ENV__ = { GA_MEASUREMENT_ID: "G-XXXXXXXXXX" };` alongside `index.html`. In that setup the CSP is yours to edit as well: add
`https://www.googletagmanager.com` to `script-src` and
`https://www.google-analytics.com` to `connect-src` in your own header and in the
meta tag, or the browser will block `gtag.js`.

### Refreshing data across tabs and devices (Optional)

Open tabs keep themselves up to date:

- **Same browser:** a change saved in one tab shows up in your other tabs of the same browser within about a second.
- **Other devices:** a tab that has been in the background re-reads the server when you return to it. By default it does this after 60 seconds away. Set `REFRESH_ON_FOCUS_SECONDS` in `.env` to change that:

  ```sh
  # .env
  REFRESH_ON_FOCUS_SECONDS=120   # whole seconds; 0 = refresh on every return
  ```

The same startup script that writes `GA_MEASUREMENT_ID` writes this value into `env-config.js`. An empty or non-numeric value falls back to 60.

A refresh never interrupts you. It waits while a save is in progress, an edit form or dialog is open, or you are typing, and it keeps your Ledger filters and Forecast range.

### Background jobs (On by default)

The server runs a few jobs on its own, about 30 seconds after it starts and then every hour:

- **Monthly net-worth snapshot:** the server records each user's net worth for the month, even if nobody opens the app. (The *Auto-capture monthly net worth snapshot* setting only controls the app's own capture when it opens.) A month that already has a snapshot is left alone, and a user with no accounts or debts gets none.
- **Notifications:** every hour the server checks for bills due soon or today and for accounts that are low, at or below $0, or projected to run low. It shows them under the toolbar bell and, if SMTP is configured, emails them. Each user picks the alert types, days ahead and delivery in *Settings → Notifications*; low-balance amounts are set per account.
- **401(k) loan balances:** once a day, each payday's deduction is taken off every 401(k) loan's balance, with a balance-history entry. It deducts from the balance you last entered, so an extra payment recorded with *Update Balance* carries forward and the loan ends sooner. A balance is never raised. Paydays and "today" follow the server's time zone (`TZ` below).
- **Session pruning:** expired sign-in sessions are deleted every hour, along with old job history and notifications older than 90 days.

Each job runs once per period, even across restarts, and a failure is logged and retried on the next hour. To turn every job off, set `JOBS_ENABLED=false` in `.env`. Days, months and hours follow the server's time zone, UTC unless you set `TZ`:

```sh
# .env
JOBS_ENABLED=true      # false turns background jobs off
TZ=Europe/Warsaw       # optional; default UTC
```

### Sign-in and API limits (#759)

Sign-in is throttled per account as well as per address: after 5 failed attempts in a row on one email, the account refuses sign-in for a delay that doubles (1, 2, 4, 8, then 15 minutes at most), and a success, a password reset or a quiet hour clears it. The count is kept in Postgres, so a restart does not reset it, and an unknown email is counted the same way (the answer never reveals which accounts exist). There is no hard lockout: the delay is capped, so someone guessing cannot keep you out for more than 15 minutes at a time.

The authenticated `/api` also has a per-user budget of 600 requests a minute, shared by your sessions and API tokens. It is a safety net against a runaway script or a leaked token, far above normal use. Past it the server answers `429` with `Retry-After`. To change it:

```sh
# .env
API_RATE_LIMIT_PER_MINUTE=600   # whole number, 1 or more
```

Behind another reverse proxy set `TRUST_PROXY_HOPS=2` (see Troubleshooting), or the per-address limit is shared by every visitor.

## PostgreSQL Server Setup (Required)

Since 7.0.0 the PostgreSQL server is the only storage. The browser keeps no
financial data: without a reachable server the app shows a "Can't reach your server"
screen with a "Try again" button, and without a session it shows the sign-in screen.

**Upgrading from 6.x:** data that a 6.x browser kept in Local Storage is not on the
server. Optionally export a JSON backup from 6.x first (Account menu → Backup &
Restore), then deploy this stack and sign in in that same browser. If the server
is empty, MyFinances offers a one-time import of the browser's data. If the server
already has data, it offers to download the browser's copy as a JSON backup or to
remove it.

### Prerequisites

- Docker 24+ and Docker Compose v2 (`docker compose`, not `docker-compose`)
- Git
- A server reachable via HTTPS — the browser enforces `Secure` cookies for session tokens

### First-Time Setup (Linux / macOS)

Run the bootstrap script once after cloning:

```sh
git clone https://github.com/jasonkryst/MyFinances.git
cd MyFinances
chmod +x setup.sh
./setup.sh
```

`setup.sh` handles everything automatically:

1. Generates a 64-hex-character cryptographically random Postgres password and writes it to `.env` as `POSTGRES_PASSWORD` (the file is restricted to its owner)
2. Starts the `postgres` and `server` containers (`docker compose up -d`)
3. Runs database migrations (`docker compose run --rm server npm run migrate up`)
4. Prompts you to create the admin user (`docker compose run --rm server node scripts/create-user.js`)

Since 8.0.0 the credentials are environment variables (`POSTGRES_PASSWORD`, and
`SMTP_PASSWORD` for email), not Docker secret files. Compose refuses to start without
`POSTGRES_PASSWORD`. `server/docker-entrypoint.sh` builds `DATABASE_URL` from it at
startup (percent-encoded, so any character is safe), and the backup service passes it
to `pg_dump`. Treat `.env` like a password: keep it private (`chmod 600 .env`), out of
version control (`.gitignore` already excludes it) and in your host backups. The values
also show in `docker compose config` and `docker inspect` output, so don't paste those
publicly.

### First-Time Setup (Windows)

```powershell
git clone https://github.com/jasonkryst/MyFinances.git
cd MyFinances
.\setup.ps1
```

The PowerShell script is functionally identical to `setup.sh`.

### HTTPS Requirement

Session cookies are `httpOnly`, `Secure`, and `SameSite=Strict`. HTTPS is required
for the browser to send them. For production:

- Add Nginx in front of the stack (see the Nginx section above) with a valid TLS cert
- Or use Cloudflare Tunnel / Traefik for automatic TLS with zero config
- The session/CSRF cookies' `Secure` flag is derived **per-request** from whether the
  request arrived over HTTPS. The proxy that terminates TLS (Nginx Proxy Manager, Traefik,
  Caddy, a tunnel) sends `X-Forwarded-Proto: https`; the stack's nginx passes it on (before
  8.35.2 it replaced it with its own `http`, so cookies were never `Secure` behind a proxy,
  SEC-05), and Express reads it through `trust proxy`. Plain-HTTP access on your LAN still
  works: no header, no `Secure` flag. To check, sign in over HTTPS and look at the
  `Set-Cookie` response header in the browser's developer tools: it must end in `Secure`.
- If another reverse proxy sits in front of the stack's nginx, set `TRUST_PROXY_HOPS=2` so the server
  reads the real client address (see Troubleshooting).
- **Set `PUBLIC_URL`** to the address you open the app at (`PUBLIC_URL=https://finances.example.com` in
  `.env`). Password-reset emails and calendar-feed links point there. Without it, reset links use the
  address you last signed in on, and no reset email is sent until you have signed in once on 8.35.2 or later.
  The links are never built from the request that asks for the reset, whose host anyone reaching the stack
  could choose (SEC-06).
- **Turn on HSTS at the TLS proxy** (Nginx Proxy Manager: the host's SSL tab, "Force SSL" and "HSTS Enabled")
  so browsers never send the session cookie over `http://`, and don't port-forward the stack's own port
  (32900): publish it only on your LAN, or bind it to `127.0.0.1` when the proxy runs on the same host.
- **Import size limit.** Restoring or merging a backup (since 8.4.0) is one `POST /api/import` request of up to
  25 MB; every other API request is limited to 1 MB. The stack's nginx has a `location = /api/import` for it
  (`client_max_body_size 25m`, 120 s read timeout). A reverse proxy in front of the stack needs the same limit
  for that path, or large backups fail with `413 Request Entity Too Large` (nginx: `client_max_body_size 25m;`
  and `proxy_read_timeout 120s;` on `location = /api/import`; Nginx Proxy Manager: an advanced custom location
  with the same two lines; Traefik: a `buffering` middleware with `maxRequestBodyBytes`; Caddy: `request_body`
  `max_size 25MB`). The import is one database transaction, so a request that is cut off changes nothing.

### Portainer GitOps (Automated Deploys on Push)

Portainer can watch your GitHub repository and redeploy automatically on every push to `main`.
Every merge to `main` that changes the app is released (release-please): the release's
images are published first, then the merge that pins them in `docker-compose.yml` lands, so
the next poll pulls images that already exist. Nothing is built on your host, and
**Re-pull image** is not needed (a new version tag is pulled because the host lacks it).
To roll back, set the stack variable `MYFINANCES_VERSION` to the previous version (for
example `8.27.0`) and redeploy; the old images stay published. Remove it to follow `main`
again.

1. Portainer → **Stacks** → **Add stack** → **Repository**
2. **Repository URL**: `https://github.com/jasonkryst/MyFinances`
3. **Compose file path**: `docker-compose.yml`
4. **Branch**: `main`
5. Enable **Auto update** — choose polling (every few minutes) or a webhook for instant deploys
6. Under **Environment variables**, add:
   - `SESSION_TTL_DAYS` = `7` (or your preferred session lifetime)
   - `POSTGRES_PASSWORD` = a long random value, for example the output of
     `openssl rand -hex 32`. Postgres applies it only when the data volume is first
     created, so keep it: changing it later needs the steps under
     [Changing the database password](#changing-the-database-password).
   - For email, `SMTP_PASSWORD` with the other `SMTP_*` values; see Email Notifications below.

> **One-time vs. ongoing:** `setup.sh` only needs to run once to generate the password and
> create the admin user. After that, Portainer handles all future deploys automatically:
> each release lands on `main`, and the stack pulls it on the next poll.

> **Backup container restarting or never healthy under Portainer (before 8.25.1).** The
> `backup` service used to bind-mount its scripts from `./server/scripts`. A Repository stack
> resolves that path inside Portainer's own copy of the repository, which the Docker host does
> not have, so Docker mounted empty directories instead. The container then restarted
> forever with nothing in its log and never turned healthy. Since 8.25.1 the scripts are built
> into the `myfinances-backup` image (published with each release, from 8.27.0 on), and the
> container takes a backup as it starts. Empty directories Docker
> created on the host for the old mounts are harmless; you can delete them.

### Managed PostgreSQL (Optional)

The default stack runs its own Postgres container. If you would rather use a managed
database (Neon, Supabase, Amazon RDS, DigitalOcean, Azure, ...), point the server at it
with the managed override file. This is an alternative to the bundled database, not an
addition: **your financial data then lives on the provider's servers**, encrypted in
transit but not in your hands, which is a real trade against the "self-hosted, nothing
leaves my machine" default. The app itself needs no extensions and no superuser rights.

**What has been checked.** The full server (every migration, then serving requests) was
started against a PostgreSQL 16 server that requires TLS and signs with a private CA, the
same situation as RDS and Azure, with and without the CA trusted. It has not been run
against a provider account; if you try one, please tell us what you hit (issue #96).

1. **Create an empty database and a role that owns it** (it creates tables and runs
   migrations, so it needs `CREATE` on the schema). Check your plan's connection limit:
   the server keeps up to 10 connections open, plus one while migrating.
2. **Use the provider's direct connection string, not a pooled one** (Neon's "pooled",
   Supabase's transaction pooler, pgBouncer). Migrations take a session-level lock and the
   server sets per-connection options, which a transaction pooler may refuse or not preserve.
3. **Set `DATABASE_URL`** in `.env` or your stack variables, for example
   `DATABASE_URL='postgres://myfinances:PASSWORD@ep-example.us-east-2.aws.neon.tech/myfinances'`
   (percent-encode `@ : / ? #` in the password). Keep a placeholder `POSTGRES_PASSWORD=unused`
   as well: the main compose file still requires the variable, and nothing reads it here.
4. **Start with the override:**
   `docker compose -f docker-compose.yml -f docker-compose.managed.yml up -d`.
   The bundled `postgres` and `backup` services do not start. Migrations run when the
   server starts, so no shell access to the database host is needed.
5. **Create the user:** `docker compose -f docker-compose.yml -f docker-compose.managed.yml run --rm server node scripts/create-user.js`.
   The server still supports a single user (see #97), whichever database it uses.

**TLS is automatic.** Any host other than `postgres`, `localhost` and the loopback
addresses is reached over TLS with the certificate fully checked, for the server and for the
start-up migrations alike (before 8.22.1 the migrations used a plain connection unless the
URL asked for TLS). Providers with a public certificate (Neon, Supabase) work as they are. If
the provider signs with its **own CA** (RDS, Azure, ...), download its CA file, save it as
`db-ca.pem` next to the compose files and uncomment the two lines marked `CA:` in
`docker-compose.managed.yml` (that sets `NODE_EXTRA_CA_CERTS`). Without it the server
refuses to start with "unable to verify the first certificate", which is the safe failure.
Do not use `sslmode=no-verify` or `sslmode=disable` in the URL: they are honoured, because
the URL is the operator's to set, but they switch the protection off.

**Backups are the provider's job.** The `backup` service only dumps the bundled database. Turn
on the provider's automated backups (point-in-time recovery if offered), and keep an
occasional off-provider copy with `pg_dump` or the app's own export. Settings > Backup &
Restore still works as before. Keep Postgres in UTC (see "Database time zone" below), and
back up `BANK_IMPORT_KEY` if you use the bank import.

**Changing back.** Restore a backup (`pg_dump` of the managed database, or the app's export)
into the bundled container, remove the override and the `DATABASE_URL` line, and start the
default stack.

### Changing the database password

Postgres stores the password inside its data volume when the volume is first created,
so changing `POSTGRES_PASSWORD` alone locks the server out. To change it, set the new
password in the database first, then in the variable:

```bash
docker compose exec postgres psql -U myfinances -d myfinances -c "ALTER ROLE myfinances PASSWORD 'NEW-PASSWORD';"
```

Then put the same value in `POSTGRES_PASSWORD` (`.env` or the stack variables) and run
`docker compose up -d`, which restarts the server and the backup service with it.

### The database role the server uses

The server does not connect as `myfinances`, the superuser the Postgres image creates.
At every start it sets up `myfinances_app`: no superuser, no CREATEDB or CREATEROLE,
owner of the app's tables (so updates still migrate them), with a password derived from
`POSTGRES_PASSWORD`. Changing that password as above changes this one at the next start.
Nothing to do when you update: the first start hands the existing tables over. If a bug
ever let a request reach the database, this role cannot run programs in the Postgres
container or read its files; a superuser can. Backups still use `myfinances`.

If the server stops at start with "could not set up the myfinances_app database role",
its log says why; `DB_APP_ROLE=false` starts it as the superuser, as before, while you
fix it. A managed database (`DATABASE_URL`) is used exactly as given.

### Upgrading to 8.0.0

8.0.0 replaces the Docker secret files with environment variables:
`secrets/postgres_password.txt` becomes `POSTGRES_PASSWORD`, and
`secrets/smtp_password.txt` becomes `SMTP_PASSWORD`. Compose no longer reads either
file and refuses to start without `POSTGRES_PASSWORD`. Before you pull 8.0.0 and restart:

1. **Set `POSTGRES_PASSWORD` to the current database password**, the contents of
   `secrets/postgres_password.txt`. It has to match what the existing database uses;
   a different value locks the server out. From the deployment directory (the folder with
   `docker-compose.yml`):
   - Linux or macOS: `printf "POSTGRES_PASSWORD='%s'\n" "$(tr -d '\r\n' < secrets/postgres_password.txt)" >> .env && chmod 600 .env`
     (the single quotes keep `$`, `#` and spaces literal; a password containing a single
     quote has to be a stack or shell variable)
   - Portainer: add a `POSTGRES_PASSWORD` stack variable with the file's contents, and
     remove the `POSTGRES_SECRET_FILE` variable.

   To use a new database password instead, follow
   [Changing the database password](#changing-the-database-password) first.
2. **If you send email, set `SMTP_PASSWORD`** with the other `SMTP_*` values (rotating
   it is a good idea). Without email, skip this step.
3. **Remove the old secret files** once the stack runs on 8.0.0:
   - Linux or macOS: `rm -f secrets/postgres_password.txt secrets/smtp_password.txt`
   - Windows PowerShell: `Remove-Item secrets\postgres_password.txt, secrets\smtp_password.txt -ErrorAction SilentlyContinue`
   - Portainer: delete both files from the host secrets folder you created during setup
     (for example `/opt/myfinances/secrets/`).
4. **Remove `POSTGRES_SECRET_FILE` and `SMTP_SECRET_FILE`** from `.env` or the stack
   variables if you set them; nothing reads them now.
5. Run `docker compose up -d`, or redeploy the stack.

Don't re-run `setup.sh`/`setup.ps1` for this on an existing deployment: they reopen
registration and try to create a user.

### Updating After Initial Setup

Once the stack is running, an update is the new release's `docker-compose.yml` (or let
Portainer auto-deploy):

```sh
git pull origin main
docker compose pull                                    # fetch the release's images
docker compose up -d                                   # restart containers on them
docker compose run --rm server npm run migrate up      # apply any new migrations
```

Portainer auto-update handles steps 2–3 automatically. The server also applies any pending
migrations every time it starts, and refuses to start if one fails, so the last command is
optional; running it just shows the result sooner. `CHANGELOG.md` names the migration number in
each release that adds one.

### Password checks, sign-in emails and API tokens

- **Breached-password check (optional).** Set `SECURITY_CHECK_BREACHED_PASSWORDS=true` in `.env` to reject new passwords found in Have I Been Pwned. The server needs outbound HTTPS to `api.pwnedpasswords.com` (or set `SECURITY_BREACH_CHECK_URL` to a mirror), sends only a 5-character hash prefix, and accepts the password if the service can't be reached. It is off by default.
- **Too many wrong passwords.** After 5 failed sign-ins in a row an account refuses sign-in for a while (1 minute, doubling to 15), even with the right password. A browser that has signed in to the account before is not held up by this (it keeps a `trusted_device` cookie for 180 days, renewed at each sign-in), so someone who knows your email can't keep you out. That browser is still limited to 5 failures per 15 minutes from its address. Changing or resetting the password makes every browser earn its trust again by signing in.
- **Emails need SMTP.** The new-device sign-in email and the notification emails are sent only when SMTP is configured (see "Email Notifications (Optional)" below). Without it, alerts still appear in the app.
- **Read-only API tokens.** Settings → Security creates tokens that read your data with `GET` requests and an `Authorization: Bearer mft_...` header. A token is a bearer credential: serve the stack over HTTPS and keep tokens as private as a password. The bundled nginx passes the `Authorization` header to the server unchanged, and so do other reverse proxies by default; if yours strips it, tokens will answer `401`.
- **Dashboards.** `GET /api/summary` gives Home Assistant, Homepage or Glance the main figures in one request; see [docs/integrations.md](docs/integrations.md).
- **API documentation.** `GET /api/openapi.json` returns an OpenAPI 3.1 description of every `/api` endpoint: its fields, how to sign in or use a token, and the error codes. It needs a session or a token like the rest of `/api`, so fetch it with your token (`curl -H "Authorization: Bearer mft_..." https://<host>/api/openapi.json`) and open it in any OpenAPI viewer or client generator. Each pull request's CI run also keeps a copy as the `openapi` artifact.

### Backup and Restore

The `postgres-data` named volume (`docker-compose.yml`) holds the data, and since 8.47.0 the
`attachments-data` volume holds attached files ([Attachments](#attachments)). Losing them loses
everything. Root-level scripts wrap `pg_dump`/`pg_restore` so backups don't require remembering
`docker exec` invocations:

```sh
# Linux / macOS
./backup.sh                              # writes ./backups/myfinances-<timestamp>-v<version>.dump (+ .attachments.tar)
./restore.sh backups/<file>.dump backups/<file>.attachments.tar

# Windows
.\backup.ps1                             # writes .\backups\myfinances-<timestamp>-v<version>.dump (+ .attachments.tar)
.\restore.ps1 -Path backups\<file>.dump -Attachments backups\<file>.attachments.tar
```

- `backup.sh`/`backup.ps1` take a consistent snapshot via `pg_dump -Fc` (Postgres's compressed
  custom format) without blocking normal reads/writes, and are safe to run against a live stack.
  Override the output directory with `BACKUP_DIR` (bash) or `-BackupDir` (PowerShell).
- `restore.sh`/`restore.ps1` are **destructive**: they replace everything in the database
  with the dump (since 8.33.0 also tables a newer version had added, so an older backup restores too),
  and prompt for confirmation first (skip the
  prompt with `--yes` / `-Yes`). Since 8.24.1 a restore is **all or nothing**:
  - the file is checked before anything is touched: a missing, empty or unreadable file (not a
    `pg_dump` custom-format archive) is refused, and the database is not touched;
  - the restore runs as **one transaction** (`server/scripts/restore-dump.sh`), so a dump
    cut off part-way, or one that fails late, rolls everything back and the script says the
    database is unchanged;
  - the script **stops the `server` container** for the restore and starts it again afterwards,
    whether the restore worked or not (if it was not running, it stays stopped). You no longer
    need to restart it yourself. Postgres must be running (`docker compose up -d postgres`).
  - the attachments tar, when given, is read to the end before anything is touched, and replaces
    the files only after the database restore worked. Without it the files stay as they are, and
    the script says so; an attachment whose file is not there shows as missing in the app.
- **Built-in nightly backups.** The stack's `backup` service runs `pg_dump` daily at 2 am
  (`BACKUP_SCHEDULE`, in the `TZ` time zone, default UTC) into the `backup-data` volume and keeps 7 days (`BACKUP_RETENTION_DAYS`).
  Since 8.24.1 it also takes a backup each time it starts (`BACKUP_ON_START`, default `true`; it
  waits for the server's migrations first), and it is **healthy only when the newest backup is
  recent, not empty and readable**: younger than `BACKUP_MAX_AGE_HOURS` (default 26). A schedule
  less often than daily needs a higher value (weekly: 170 or more), or the container reports
  unhealthy between runs. `docker compose ps backup` shows `(unhealthy)` when backups have stopped
  working, and `docker inspect --format '{{json .State.Health}}' $(docker compose ps -q backup)` says which check
  failed. Check it with `docker compose ps backup` (Up and healthy, not Restarting) and
  `docker compose logs backup`; commands are in
  [`server/README.md`](server/README.md#automated-backups). **Before 7.18.3 this container
  crash-looped and never ran** (#656): after upgrading, run `docker compose up -d` and take one
  backup straight away with `docker compose run --rm --no-deps backup sh /usr/local/bin/docker-backup.sh`.
  That volume lives on the same host as the database, so it does not survive losing the host.
- **Backups before an update (8.33.0, #897).** The database remembers which app version last ran on it.
  Before the server starts, the one-shot `pre-update-backup` service compares that with the new version
  and, if they differ, takes a backup while the data is still in its old form. It then shows as
  `Exited (0)`, which is normal.
  - **The name says which version made the backup:** `myfinances-<time>-v8.33.0-before-v8.34.0.dump`.
    Nightly and start-up backups end in `-v8.34.0.dump`. `unknown` means a version before 8.33.0, so the
    update to 8.33.0 itself writes `-unknown-before-v8.33.0.dump`.
  - The last 5 are kept (`PRE_UPDATE_BACKUPS_KEPT`); `BACKUP_RETENTION_DAYS` does not remove them.
  - **If the backup fails, the server does not start** and the database is unchanged.
    `docker compose logs pre-update-backup` says why. Fix it (often a full disk) and run
    `docker compose up -d` again, or redeploy the stack in Portainer. `PRE_UPDATE_BACKUP=false`
    updates without a backup.
  - A managed database is not covered: take a backup or snapshot with your provider before updating.
- **Undoing an update.** Anything entered since the update is lost, so export it first if you need it.
  In Portainer, run the `exec` commands in the `backup` container's console, without `docker compose exec backup`.
  1. Stop the server: `docker compose stop server`.
  2. Find the backup: `docker compose exec backup ls -l /backups`.
  3. Restore it: `docker compose exec backup sh /usr/local/bin/restore-dump.sh /backups/<file>.dump`.
     It is all or nothing: if it fails, the database is unchanged.
  4. Set `MYFINANCES_VERSION` (`.env` or the stack variables) to the version the backup came from, for
     example `8.33.0`, and run `docker compose up -d` (Portainer: redeploy). Remove the variable when you
     want to update again.
- **Backup status in the app (8.25.0, #582).** The server mounts the `backup-data` volume
  **read-only** and reads only file times and sizes (never a dump's contents). *Settings > Backup &
  Restore > Server backups* shows **OK**, **Stale**, **Missing** or **Not configured**, with the
  newest backup's time, its age, its size, the version that made it and how many are kept. It uses the same rules and the
  same `BACKUP_MAX_AGE_HOURS` as the container's healthcheck, so the app and `docker compose ps`
  agree. The hourly notifications job raises a **"Backups have stopped"** alert (in-app and/or
  email, by your notification channel) when the newest backup is older than the limit; a new
  install gets the "No backup found" alert only after the server has been up longer than the
  limit, so the first backup has time to run. A fresh backup resolves it. Turn it off in
  *Settings > Notifications*. With the managed-database override the bundled backup service does
  not run and the app says **Not configured** (no alert); if you start the bundled backup service
  there anyway (`--profile bundled-db`), set `SERVER_BACKUP_DIR=/backups` in `.env` (not
  `BACKUP_DIR`, which is the host folder `backup.sh` writes to).
- **Copy the nightly backups off the host.** The `backup-data` volume is on the same disk as the
  database. Copy its dumps somewhere else on a schedule, from the host, a little after the 2 am
  backup. The volume's folder on the host is
  `docker volume inspect --format '{{ .Mountpoint }}' myfinances_backup-data` (the prefix is the
  compose project name: the folder name of your checkout); reading it needs root.
  - **rclone** (any cloud or SFTP remote you set up with `rclone config`), copying only finished
    dumps:
    ```sh
    # crontab (root): 3:15 every night
    15 3 * * * rclone copy "$(docker volume inspect --format '{{ .Mountpoint }}' myfinances_backup-data)" remote:myfinances-backups --include 'myfinances-*.dump' --include 'myfinances-*.attachments.tar'
    ```
    `copy` never deletes on the remote, so the remote keeps more than the volume's 7 days; prune it
    with the provider's lifecycle rules or `rclone delete --min-age 90d`.
  - **restic** (encrypted, deduplicated snapshots; set `RESTIC_REPOSITORY` and
    `RESTIC_PASSWORD_FILE` first and run `restic init` once):
    ```sh
    15 3 * * * restic backup "$(docker volume inspect --format '{{ .Mountpoint }}' myfinances_backup-data)" --exclude '*.partial' && restic forget --keep-daily 14 --keep-monthly 12 --prune
    ```
    restic encrypts the copy; with rclone, prefer a `crypt` remote, because dumps are plaintext.
- **Test a restore now and then.** A backup you have never restored is a hope. Two ways:
  - **The drill** (what CI runs): `bash tools/backup-drill.sh` (it seeds data, dumps, wipes the
    database volume, restores and compares every table). **Never run it against your real stack**:
    it wipes the database. Run it from a second checkout with its own compose project, so its
    containers, volumes and port do not touch the real ones:
    1. In the second checkout, put `COMPOSE_PROJECT_NAME=mfdrill` and a `POSTGRES_PASSWORD` in `.env`,
       and add a `docker-compose.override.yml` that renames the four containers (the defaults would
       clash with the real stack's) and moves the web port:
       ```yaml
       services:
         myfinances: { container_name: mfdrill-web, ports: !override ["32990:80"] }
         server: { container_name: mfdrill-server }
         postgres: { container_name: mfdrill-postgres }
         backup: { container_name: mfdrill-backup }
       ```
    2. Start it: `docker compose up -d`, and wait for `docker compose ps` to show it healthy.
    3. Create the test user: `printf '%s\n%s\n' drill@example.com 'a-long-Drill-Passphrase-2026!' |
       docker compose run --rm -T server node scripts/create-user.js`.
    4. Run `TEST_EMAIL=drill@example.com TEST_PASSWORD='a-long-Drill-Passphrase-2026!' bash tools/backup-drill.sh`;
       it ends with `backup drill OK`. Remove it afterwards with `docker compose down -v`.
  - **By hand**: copy a dump to a spare machine (or a second checkout with its own
    `COMPOSE_PROJECT_NAME`), start that stack, run `./restore.sh <dump>`, sign in and check that
    your accounts, the newest transactions and the Net Worth history are there.
- **Schedule off-host backups** — wire up one of the examples below (or your own), pointing `BACKUP_DIR` at storage that
  survives losing the host the `postgres-data` volume lives on:
  - **cron** (Linux/macOS) — `docs/examples/myfinances-backup.cron`, a one-line crontab entry.
  - **systemd timer** (Linux) — `docs/examples/myfinances-backup.service` +
    `myfinances-backup.timer`; preferred over cron on systemd hosts since it retries a run the
    host was offline for (`Persistent=true`) instead of silently skipping it.
  - **Windows Task Scheduler** — create a daily trigger running `powershell.exe` with
    `-File backup.ps1` from the repo root, e.g.:
    ```powershell
    schtasks /Create /SC DAILY /ST 03:15 /TN "MyFinances Backup" ^
        /TR "powershell.exe -NoProfile -File C:\path\to\MyFinances\backup.ps1"
    ```
- Dumps contain full account/debt/income data in plaintext (Postgres's custom format is not
  encrypted) — store them with the same care as the database itself, and off the host machine
  if the backup is meant to survive host loss. The attachments tar is plaintext too (receipts,
  statements).

### Attachments

Since 8.47.0 (#934) receipts, statements and other documents can be attached to transactions,
debts, accounts and reconciliations. The files are kept on the server, in the `attachments-data`
named volume, never in the database and never in the browser.

- **What is accepted.** JPEG, PNG, WebP, HEIC and PDF, recognised by their contents (a file's name
  and type are ignored). Photos lose their location and other metadata when they are stored
  (a JPEG keeps its rotation); a photo whose metadata cannot be read is refused rather than stored
  with it. HEIC photos are kept but not previewed.
- **Limits.** `ATTACHMENTS_MAX_MB` (default 10, at most 100) per file and `ATTACHMENTS_QUOTA_MB`
  (default 1024) per user; *Settings* shows how much is used. The bundled nginx lets up to 101 MB
  through on `/api/attachments`; a reverse proxy in front of it (Nginx Proxy Manager, Traefik)
  needs a body limit at least as large as `ATTACHMENTS_MAX_MB`.
- **Where the files are.** In the volume, one folder per sign-in, then the record's date:
  `<email name>-<user id>/<yyyy>/<mm>/<dd>/<file name>-<id>.<ext>`. A file is never moved after it
  is stored, even when its record changes. Deleting a record takes its attachments off it at once;
  their files stay a day (still counted in the quota) so Undo or *Change history* can bring them
  back with it. An import that replaces everything deletes the ones there were. A nightly job removes rows whose
  record is gone and moves any file that no row names (after a restore without the tar, or of an
  older database) to `.orphaned/` in the volume, same path below it, where it stays for 30 days
  before it is deleted: to get one back, move it to its old place and restore the database that
  names it.
- **Backups.** The `backup` service writes `myfinances-<time>-<label>.attachments.tar` beside each
  dump (the dump first, so the tar holds every file it names) and keeps it as long as the dump.
  `BACKUP_ATTACHMENTS=false` skips it. `backup.sh`/`backup.ps1` do the same from a running server.
  A full tar is written each time: with large attachments, size the backup volume for
  `BACKUP_RETENTION_DAYS` + `PRE_UPDATE_BACKUPS_KEPT` copies of them, or lower the retention.
- **Restore** with the tar as the second argument (`./restore.sh <dump> <tar>`,
  `.\restore.ps1 -Path <dump> -Attachments <tar>`). Without a checkout (Portainer), stop the server,
  restore the dump as in *Undoing an update*, then unpack the tar into the volume with the server
  image: `docker compose run --rm --no-deps -T --entrypoint sh server -c 'set -e; tar -xf - -C /data/attachments' < <file>.attachments.tar`.
  This adds the files over what is there; anything the restored database does not name is set aside
  by the nightly job, as above. `restore.sh`/`restore.ps1` also check the tar (no absolute paths,
  `..` or links) before they touch anything, so prefer them where you can.
- **Export.** *Settings > Backup & Restore* can export a `.zip` holding the JSON backup and every
  attached file; importing that zip brings the attachments back with the records.
- **Managed database.** The provider backs up the database but not this volume: run `backup.sh`
  (or copy the volume's folder) to keep the files too.

### Bank CSV import key (Optional)

The bank CSV import (#269) needs one secret, `BANK_IMPORT_KEY`: at least 32
random characters (`openssl rand -hex 32`). `setup.sh` and `setup.ps1` generate it into `.env`
for a new install; for an existing deployment, add it to `.env` or to the stack variables
(Portainer) and restart the server. Without it the import is switched off (the server answers
`503` and the app says so) and nothing else is affected.

The key never reaches the database. Each imported bank row is stored only as a keyed hash of its
account, date, amount and a digest of its description, so a stolen copy of the database cannot be
turned back into merchant names, and the server never receives a description at all. **Back the key
up with the database and keep it stable:** if it changes, importing a statement again can no longer
tell which rows it already brought in, and brings them in a second time.

### Two-factor sign-in key (Optional)

Two-factor sign-in (an authenticator-app code after the password) needs one secret, `TOTP_ENCRYPTION_KEY`:
at least 32 random characters (`openssl rand -hex 32`). `setup.sh` and `setup.ps1` generate it into `.env`
for a new install; for an existing deployment, add it to `.env` or to the stack variables (Portainer) and
restart the server. Without it, Settings > Security says how to enable the feature and sign-in is unchanged.

The key encrypts each account's authenticator secret in the database, so a stolen copy of the database
alone does not reveal it, and it never reaches the database itself. **Back it up with the database and keep
it stable:** if it is lost or changed, app codes can no longer be checked. Recovery codes still work, and so
does the server's script for the person with shell access:
`docker compose run --rm server node scripts/reset-totp.js` turns two-factor sign-in off for an account
(and signs it out), after which it can be turned on again from Settings > Security. A password reset never
bypasses the second step.

### Email Notifications (Optional)

The self-hosted server can send SMTP email: bill-due and balance alerts
(issue #211; without SMTP they still appear in the app), a "send test
email" action in Settings, and an automatic welcome email on account
creation. See `server/README.md`'s "Email notifications" section for
full configuration steps. `setup.sh`/`setup.ps1` prompt for it during
first-time setup; declining leaves it disabled with no further action
needed.

**The SMTP password is an environment variable (8.0.0).** Set `SMTP_PASSWORD` with
the other `SMTP_*` values: in the root `.env` file, as a Portainer stack variable, or
in the shell that runs `docker compose`. In `.env`, single-quote it
(`SMTP_PASSWORD='...'`) so `$`, `#` and spaces are kept literally; a password that
contains a single quote has to be set as a stack or shell variable. `.env` now holds
a credential, so keep it private (`chmod 600 .env`). It shows up in
`docker compose config` and `docker inspect` output, so don't paste those publicly.

**Encryption is required (#912).** With `SMTP_SECURE=false` (port 587 or 25) the
server insists on upgrading the connection with STARTTLS and sends nothing if the
mail server doesn't offer it, so the SMTP password, reset links and balances never
cross the network in clear. Every mainstream provider (Gmail, Outlook, Fastmail,
SES, Mailgun, SendGrid) supports it. For a relay on your own network that has no
TLS, set `SMTP_REQUIRE_TLS=false`. If the Settings test email fails after upgrading,
the mail log line says why.

**Upgrading from 7.x:** `secrets/smtp_password.txt` is no longer read; see
[Upgrading to 8.0.0](#upgrading-to-800) for the steps, including removing the file. If a
mail-server user is set without a password, the server logs a warning at startup.

To change the settings later, edit `.env` (or the stack variables), then run
`docker compose up -d` again to pick up the change. (Don't re-run `setup.sh`/`setup.ps1` on an existing
deployment — its later steps assume no user account exists yet and will fail on
one that already does.)

### Manual / Custom Deployment

If you prefer to manage secrets yourself, see `.env.example` for the environment variables
the server accepts. For non-Docker setups, set `DATABASE_URL` directly:

```sh
export DATABASE_URL="postgres://myfinances:yourpassword@localhost:5432/myfinances"
npm install
npm run migrate up
node scripts/create-user.js
node src/index.js
```

#### Database time zone

Run Postgres in UTC (`timezone = 'UTC'` in `postgresql.conf`, or
`ALTER DATABASE myfinances SET timezone TO 'UTC'`), and don't change it on a
database that already holds data. The bundled `postgres` container is UTC (its
`TZ` is never set; the `TZ` variable in `.env` only reaches the server and backup
containers). Migration `1755600000031` (7.0.0) turned `debts.updated_at` from a
timestamp into a date by casting in the session time zone. That cast is exact
whenever the database time zone at migration time is the one the values were
written in, which holds for the bundled container and for any database whose
time zone never changed; a database whose time zone changed in between could
see a debt's "last updated" date move by one day. The field is informational
only, and every other date column has always been a plain `date` (#472).

### Static Hosting (GitHub Pages, S3, …)

Not supported since 7.0.0: a static host cannot run the API and database the app
needs.

## Security Configuration Checklist

- [ ] HTTPS enabled (valid SSL/TLS certificate)
- [ ] Security headers configured (all 5 headers added)
- [ ] CSP policy in place (via meta tag or header)
- [ ] X-Frame-Options set to DENY
- [ ] Test files not publicly accessible
- [ ] `.git` directory not exposed
- [ ] `.env` files excluded from deployment
- [ ] Cache headers configured appropriately
- [ ] GZIP compression enabled
- [ ] Regular backups scheduled (Postgres backend only — see "Backup and Restore" above for `backup.sh`/`backup.ps1`)

## Testing Deployment

### Security Header Verification

Using curl:
```bash
curl -I https://your-domain.com

# Should show:
# X-Content-Type-Options: nosniff
# X-Frame-Options: DENY
# X-XSS-Protection: 1; mode=block
# Referrer-Policy: strict-origin-when-cross-origin
# Strict-Transport-Security: ...
```

### Security Scanning

Using online tools:
- **Mozilla Observatory**: https://observatory.mozilla.org
- **SSL Labs**: https://www.ssllabs.com/ssltest/
- **SecurityHeaders.com**: https://securityheaders.com

### Functionality Testing

The Playwright suite runs against a running stack and **wipes all of its data** before
every test, so run it only against a local or throwaway stack, never production.
See [tests/README.md](tests/README.md) for `TEST_BASE_URL`/`TEST_EMAIL`/`TEST_PASSWORD`.

```bash
# Run tests
pytest tests/ -v
pytest tests/security/ -v         # Security tests only
```

## Performance Optimization

### Enable Caching
- Cache static assets (JS, CSS, images) for 1 year
- Cache HTML for 1 hour
- Use CDN for faster delivery

### Enable Compression
- GZIP compression for text files
- Reduces bandwidth usage
- Improves load times

### Content Delivery
- Serve from multiple geographic locations
- Use CDN providers (Cloudflare, AWS CloudFront)
- Implement geographic load balancing

## Monitoring and Maintenance

### Regular Tasks
- Check security headers monthly
- Review CSP violations (if logging enabled)
- Monitor application logs
- Update certificates before expiration
- Keep server software updated

### Automated Monitoring
```bash
# Check if application is running
curl -s https://your-domain.com | grep -q '<title>MyFinances' && echo "OK" || echo "FAILED"

# Monitor certificate expiration
openssl s_client -servername your-domain.com -connect your-domain.com:443 < /dev/null | openssl x509 -noout -dates
```

## Troubleshooting

### Can't sign in ("Too many attempts")
- **The lockout.** Two limits can answer "Too many attempts"; the message says how many minutes are left.
  - **Per address:** 5 failed attempts per 15 minutes. It lives in memory, so `docker compose restart server` clears it at once.
  - **Per account (#759):** from the 5th failed attempt in a row on one email (from any address) the account refuses sign-in, even with the right password, for 1, 2, 4, 8 and then at most 15 minutes. It is stored in Postgres, so a restart does **not** clear it. It clears by itself when the time passes or after a quiet hour, when you sign in successfully, when you reset the password from the email link, or when you run `docker compose run --rm server node scripts/reset-password.js`.
- **Check the account email.** Run `docker compose exec postgres psql -U myfinances -d myfinances -c "select email from users;"`. Since 7.15.1 the email is not case-sensitive.
- **Set a new password without email.** Run `docker compose run --rm server node scripts/reset-password.js`.
- **Behind another reverse proxy** (Traefik, Nginx Proxy Manager, Caddy, Cloudflare Tunnel), set `TRUST_PROXY_HOPS=2` in `.env`. Otherwise every device shares one lockout counter.
  - **Count proxies, not management tools.** Count only proxies that requests pass through. Portainer doesn't count; the stack's own nginx does. For example, internet → Nginx Proxy Manager → this stack's nginx → server is `2`. Cloudflare with proxying on (orange cloud) adds one more.
  - **No proxy changes are needed.** Nginx Proxy Manager, Traefik and Caddy send `X-Forwarded-For` and `X-Forwarded-Proto` by default. The last quoted field in the stack nginx's access log is the forwarded client address, which shows yours is passed through.
  - **Only the outer proxy may reach the app.** Don't port-forward the app's own port (32900); publish it only on the LAN, or use a shared Docker network. With 2 trusted hops, a request that bypasses the outer proxy could forge its address and dodge the lockout.

### CSP Violations
- Check browser console for CSP errors
- Verify all resources use HTTPS
- Review CSP policy for overly restrictive rules

### CORS Issues
- Verify request origin
- Check server CORS configuration
- Ensure requests match Same-Origin Policy

### Performance Issues
- Enable caching headers
- Enable compression
- Check network waterfall in DevTools
- Verify CDN is working

## Support

For deployment questions or issues, please refer to:
- `SECURITY.md` - Security configuration details
- `README.md` - General project information
- Server documentation for your hosting platform

---

**Last Updated:** August 31, 2026  
**Version:** 1.1
