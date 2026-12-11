# Backup verification, part B: backup status in the app and a stale-backup alert

Date: 2026-12-10. Status: design, owner-approved in conversation. Part A (safe restore, real
healthcheck, restore drill) merged as PR #848 (8.24.1): `2026-12-10-backup-verification-design.md`.
Closes the rest of #582.

## Why

Part A made a failing backup visible to Docker (`docker compose ps` shows `unhealthy`). Nobody
looks there. The person who loses data is the one using the app, so the app must say when
backups have stopped, where they already look: Settings and the notification bell (and email,
if they turned it on).

## Goals

- Settings → Backup & Restore shows the server backup state: **Ok**, **Stale**, **Missing** or
  **Not configured**, with the newest backup's time (the viewer's locale and time zone), its age,
  its size, how many backups are kept, and the age limit.
- A **stale-backup notification** (`backupStale`), on by default, raised by the hourly
  notifications job, at most once per stale stretch, resolved when a fresh backup appears. It
  follows the user's existing channel choice (in-app, email or both) and delivery (per event or
  digest), and has its own on/off toggle in Settings → Notifications.
- DEPLOYMENT.md documents copying backups off the host (rclone and restic recipes) and testing a
  restore (the part A drill, and a manual recipe). Together with the above this closes #582.

## Non-goals

- Running `pg_restore -l` from the app (the server image has no Postgres tools; the container
  healthcheck from part A already checks readability). The app reads **file metadata only**.
- Triggering a backup or a restore from the app.
- Off-host copying done by the app.
- Any admin/role concept: the server supports one user (#97). Everyone signed in may see it.

## Anti-goals

- The app must never read, serve or expose dump contents, or let a request choose the directory
  (the path comes from configuration only).
- The status must never make `/health` or start-up fail: a missing or unreadable directory is a
  state to show, not an error.
- No false alarms in the managed-database setup, where the bundled backup service does not run:
  that is "Not configured", never "Missing", and raises no notification.

## Constraints (from CLAUDE.md)

- A new notification type needs: `NOTIFICATION_TYPES`, a pref (`NOTIFY_BACKUP_STALE` in
  `settingsSchema.js`, in `SETTINGS_EXPORT_SCHEMA`/`isAllowedSetting`), the email template text,
  `CATEGORY_BY_TYPE`/`NOTIFY_FILTER_TYPES` (`notificationsFilter.js`, `settingsSchema.js`), icons
  (`notificationsCenter.js`, `notificationsPage.js`), locale keys (en/es/pl, real translations),
  the render-guard fixtures (`tests/features/i18n_render_support.py`), and the toggle row in
  `notificationSettings.js` plus its `index.html` markup.
- `notificationsCore.js` is a pure shared module: no DOM/network imports; the server passes data in.
- Every user-visible string through `t()`/`data-i18n`; dates through the cached `utils.js`
  formatters; `escapeHtml` for anything interpolated into `innerHTML`.
- Read every response body; a 401 goes through `requestLogin(app)`.
- New `/api` route behind `requireSession` (it reveals no credential, so not in
  `TOKEN_DENIED_PATHS`).
- Version: minor bump (new user-facing feature): `APP_VERSION`, CHANGELOG, `sw.js` `CACHE_NAME`,
  and a `WHATS_NEW_ENTRIES` entry. A new statically imported `src/*.js` module joins
  `PRECACHE_URLS`.
- Compose: part A's rule stands: one-off `docker compose run` of `backup` uses `--no-deps`.

## Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| **A. Server reads the backup volume, mounted read-only** (BookWheel's shape) | One read-only mount and an env var; works for any schedule; the app sees exactly the files the healthcheck sees | **Picked** |
| B. Backup container writes a status JSON file the server reads | Could include `pg_restore -l` results; but a second source of truth, and a broken backup container also stops updating the file (needs its own staleness logic anyway) | Rejected |
| C. Server asks Docker for the backup container's health | Needs the Docker socket in the app container: a serious privilege for a finance app | Rejected |

Owner decisions (2026-12-10): visible to every signed-in user; the stale alert is on by default;
placed on the existing Backup & Restore settings page; one age limit (`BACKUP_MAX_AGE_HOURS`)
shared with the healthcheck.

## Design

### 1. Compose and configuration

- `server` gets `backup-data:/backups:ro` and two env values: `BACKUP_DIR: "${BACKUP_DIR:-/backups}"`
  and `BACKUP_MAX_AGE_HOURS: "${BACKUP_MAX_AGE_HOURS:-26}"` (the same variable the healthcheck reads).
- `docker-compose.managed.yml` sets `BACKUP_DIR: "${BACKUP_DIR:-}"` on `server`: empty by default →
  **Not configured**. It does not touch the server's volumes (a `!reset` would also drop the
  commented-out CA mount once a user enables it); the empty `backup-data` volume stays mounted,
  harmlessly. *Builder's call:* someone who runs the managed override **and** starts the bundled
  backup service anyway (`--profile bundled-db`) sets `BACKUP_DIR=/backups` in `.env`; DEPLOYMENT.md
  says so.
- `docker-compose.dev.yml` and the test compose files: check whether they redefine `server`
  volumes; keep the mount wherever the backup service runs.

### 2. Server: `server/src/backupStatus.js` (pure-ish, filesystem only)

`getBackupStatus({ dir, maxAgeHours, now })` returns:

```
{ state: 'ok' | 'stale' | 'missing' | 'notConfigured',
  newest: { name, modifiedAt (ISO), sizeBytes } | null,
  count,             // finished dumps: myfinances-*.dump (never *.dump.partial)
  maxAgeHours }
```

Rules (the same as `backup-healthcheck.sh`):
- `dir` empty/unset → `notConfigured` (no filesystem access).
- `dir` missing or unreadable → `missing` (logged once per process at warn level, not per request).
- No finished dump, or the newest is empty (0 bytes) → `missing`.
- *Builder's call, matching `backup-healthcheck.sh` exactly* (`find -mmin -N`, whole minutes):
  `ok` only while the newest dump's age in whole minutes is **less than** `maxAgeHours * 60`;
  exactly at the limit is `stale`. The app and Docker never disagree.
- "Newest" by modification time; ties broken by name.
- `maxAgeHours`: CR/LF stripped; not a positive whole number → 26.
- Symlinks are followed with `stat`; anything that is not a regular file is ignored.

### 3. Server: `GET /api/backups/status`

New route file `server/src/routes/backups.js`, behind `requireSession`. Returns the object above.
No query parameters. Never 500 for filesystem problems (they are states). Read-only API tokens may
call it.

### 4. Notification: `backupStale`

- `notificationsCore.js`: a pure `computeBackupEvents(backupStatus, prefs, now, serverStartedAt)`
  returning `{ events, activeEpisodes }` in the same shape as `computeNotificationEvents`.
  *Builder's call (the "no false alarms" anti-goal):* a fresh install has no backup until the
  start-up backup finishes (or until 2 am with `BACKUP_ON_START=false`), so **`missing` alerts only
  once the server has been up longer than `maxAgeHours`** (`serverStartedAt` = the process start
  time, passed in by the job). Settings shows Missing at once. `stale` always alerts (a stale dump
  exists, so backups did run and stopped). When `prefs.backupStale` and the state alerts: one event, `episodeKey: 'backupStale'`,
  `dedupeKey: 'backupStale|<todayIso>'`, params `{ state, newestAt, maxAgeHours }`; the episode is
  active. `ok` and `notConfigured`: nothing, so an open episode resolves.
- `server/src/jobs/notifications.js`: computes the status once per run and merges its events and
  episodes with each user's own (the existing insert/skip-open/resolve logic then does the rest).
  When `JOBS_ENABLED=false` (test stacks) nothing runs, as today.
- Prefs: `NOTIFY_BACKUP_STALE` (default on) in `getNotificationPrefs`, toggle row in Settings →
  Notifications.
- Text: "Server backups have stopped: the newest is from {date}" (stale) / "No server backup was
  found" (missing). Email template subject "Backups have stopped". Filter category `backup`.
  Icon 💾. Clicking it opens Settings → Backup & Restore (`notificationViewTarget`).

### 5. UI: Settings → Backup & Restore, "Server backups" section

Above the existing JSON export. Loaded when the page opens (not at boot), through a lazy module
or the existing settings module (builder's choice, within the first-paint budget).

```
Server backups                                  [ Stale ]
Newest backup: Dec 9, 2026, 2:00 AM (38 hours ago) · 1.2 MB
7 backups kept · counted as stale after 26 hours
```

- Badge: Ok (success colour), Stale and Missing (warning style, `var(--danger-text)` text),
  Not configured (neutral).
- Not configured: "This server does not run the bundled backup service (for example with a
  managed database). Use your provider's backups." Missing: "No backup found. Check the backup
  container: `docker compose ps backup`."
- Failed request: an inline error, and no stale data left on screen.
- The badge is text, not colour only; the section is a labelled region; contrast measured with
  `contrast_utils.py`.

### 6. Docs (#582)

- DEPLOYMENT.md "Backup and Restore": the Settings section and the alert; **off-host copies**:
  an rclone recipe and a restic recipe that copy `myfinances-*.dump` from the `backup-data`
  volume on a schedule; **restore test**: how to run `tools/backup-drill.sh` against a scratch
  stack, and the manual recipe (restore into a scratch stack, sign in, check counts).
- server/README "Automated backups": the server's read-only mount and what the app reads.

### 7. Tests

- Server (`node:test`): `backupStatus` for every state (empty dir setting, missing dir, no dumps,
  only `.partial`, empty newest, exactly at the limit = ok, just over = stale, CR in the limit,
  non-numeric limit, symlink to a file, non-file entry ignored); the route (401 without a
  session, 200 shape).
- Jest: `computeBackupEvents` (each state × pref on/off; episode key and dedupe key); the prefs
  default; the filter mapping and view target.
- Playwright: the section renders each state from a stubbed response (`app_page_no_sw` +
  `page.route`), the warning badge only for Stale/Missing, the error path clears old data; the
  toggle saves; the i18n render guard gets the new fixtures. New test files join a CI shard.
- Static: compose mounts the volume read-only on `server`; the managed override empties
  `BACKUP_DIR`.

## Left to the builder

- Exact copy wording within the meaning above, and the translations.
- Whether the section's code lives in `settingsBackup.js` or a new lazy module.
- Which shard the new Playwright file joins (by measured time).
- Badge colours, within the contrast rule.
- Email date formatting: the email template is English-only and formats dates in UTC today;
  follow it (say "UTC").
- Opening Settings → Backup & Restore from a notification: `notificationViewTarget` returns main
  pages only today; extend it (or the click handler) to open a Settings page, through the router
  (`switchPage`/Settings open), never `history.pushState` directly.
