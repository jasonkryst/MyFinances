# Backup Status (part B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settings → Backup & Restore shows the server backup state, and a `backupStale` notification tells the user when backups stop.

**Architecture:** The server mounts the `backup-data` volume read-only and reads file metadata in `server/src/backupStatus.js`, served by `GET /api/backups/status`. The hourly notifications job passes that status into a pure `computeBackupEvents` in `src/notificationsCore.js`; the existing insert/skip-open/resolve logic does the rest. The Settings section fetches the endpoint when the Backup page opens.

**Tech Stack:** Node/Express (server, `node:test`), vanilla ES modules (frontend, Jest), Playwright/pytest, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-10-backup-status-design.md`

## Global Constraints

- Worktree `C:\_s\MyFinances-backup-b`, branch `feat/backup-status`, from `main` at 8.24.1.
- Status shape: `{ state: 'ok'|'stale'|'missing'|'notConfigured', newest: { name, modifiedAt, sizeBytes, ageMinutes } | null, count, maxAgeHours }`.
- Finished dumps match `myfinances-*.dump` only (never `*.dump.partial`); non-regular files ignored; newest by mtime, ties by name.
- `ok` only while whole-minute age `< maxAgeHours * 60` (exactly at the limit is `stale`), matching `backup-healthcheck.sh`.
- `maxAgeHours`: CR/LF stripped; not a positive whole number → 26. Env `BACKUP_MAX_AGE_HOURS` (default 26), `BACKUP_DIR` (base compose `${BACKUP_DIR:-/backups}`, managed override `${BACKUP_DIR:-}`).
- Empty `BACKUP_DIR` → `notConfigured` with no filesystem access; dir missing/unreadable, no dump, or empty newest → `missing`.
- Notification type `backupStale`; pref key `notifyBackupStale` (`NOTIFY_BACKUP_STALE`), default on; episode key `backupStale`; dedupe key `backupStale|<todayIso>`; params `{ state, newestAt, maxAgeHours }`; filter category `backup`; icon 💾; opens Settings → Backup & Restore.
- `missing` alerts only when the server process has been up longer than `maxAgeHours`; `stale` always alerts; `ok`/`notConfigured` never.
- Every string via `t()`/`data-i18n` with en/es/pl; dates via `utils.js` cached formatters; `escapeHtml` on interpolation; CSP: no inline styles.
- Version: minor bump to 8.25.0 (`APP_VERSION`, CHANGELOG, `sw.js` `CACHE_NAME`, `WHATS_NEW_ENTRIES`); a new statically imported `src/*.js` joins `PRECACHE_URLS`.
- One-off `docker compose run` of `backup` keeps `--no-deps` (part A guard).
- Owner allowed merging once CI is green (2026-12-10).

## Review Focus

1. **Server clock vs browser clock** (a laptop with a wrong clock): the age shown must be the server's (`ageMinutes` from the server), not `Date.now() - modifiedAt` in the browser. Test: server test asserts `ageMinutes`; UI test stubs an old `modifiedAt` with small `ageMinutes` and asserts the shown age uses `ageMinutes` (Task 4).
2. **Files the server user can't read** (the server runs as a non-root user; dumps are written by root in the backup container): real-stack check that the endpoint reports `ok` after a backup (Task 1, Step 6).
3. **An unexpected status payload** (older server, proxy error page returning HTML 200): the section shows the error state, never "undefined". Test in Task 4.
4. **Email-only channel with SMTP off**: no in-app row, no crash; covered by the existing job logic. Test: job test with `channel: 'email'` and email unconfigured inserts the row with `show_in_app=false` (Task 2).
5. **Status read fails inside the job** (filesystem throws): the job still runs every user's other alerts. Test in Task 2.

---

### Task 1: Backup status on the server

**Files:**
- Create: `server/src/backupStatus.js`, `server/src/routes/backups.js`, `server/test/backupStatus.test.js`
- Modify: `server/src/app.js` (mount route), `docker-compose.yml` (server volume + env), `docker-compose.managed.yml` (server env), `tests/features/test_backup_service.py` (compose guards)

**Interfaces:**
- Produces: `export async function getBackupStatus({ dir, maxAgeHours, now = new Date() }) -> Promise<Status>`; `export function parseMaxAgeHours(raw) -> number`; `export function backupStatusFromEnv(now?) -> Promise<Status>` (reads `process.env.BACKUP_DIR`, `BACKUP_MAX_AGE_HOURS`). Route `GET /api/backups/status` → `200 Status`.

- [ ] **Step 1: Failing server tests** (`backupStatus.test.js`, temp dirs via `fs.mkdtemp`, mtimes via `fs.utimes`):
  `notConfigured when dir is ''`; `missing when dir does not exist`; `missing with no dumps`; `missing when only a .dump.partial exists`; `missing when the newest dump is empty`; `ok just under the limit (age 26*60-1 min)`; `stale exactly at the limit (26*60 min)`; `newest by mtime, ties by name`; `count ignores .partial and directories`; `symlink to a dump is followed`; `parseMaxAgeHours('26\r') === 26`, `('170h') === 26`, `('0') === 26`, `('48') === 48`; `ageMinutes is whole minutes from now`; route: `401 without a session`, `200 with the Status shape` (use the existing test helpers' signed-in agent).
- [ ] **Step 2: Static failing tests** in `test_backup_service.py`: server service mounts `backup-data:/backups:ro`; server env has `BACKUP_DIR: "${BACKUP_DIR:-/backups}"` and `BACKUP_MAX_AGE_HOURS: "${BACKUP_MAX_AGE_HOURS:-26}"`; `docker-compose.managed.yml` server env has `BACKUP_DIR: "${BACKUP_DIR:-}"`.
- [ ] **Step 3: Run, expect FAIL:** server suite (`server/test/backupStatus.test.js`, Docker recipe from memory) and the pytest file.
- [ ] **Step 4: Implement** `backupStatus.js` (fs/promises `readdir` + `stat`; warn once per process on an unreadable dir), the router (`router.get('/status', ...)`), `api.use('/backups', backupsRouter)` in `app.js`, the compose edits.
- [ ] **Step 5: Run, expect PASS.**
- [ ] **Step 6: Real stack** (isolated `-p mfb` project, no ports, test user created): after the start-up backup, `GET /api/backups/status` from inside the server container returns `state: 'ok'`, `count >= 1`. With the managed override's env (`BACKUP_DIR=`) it returns `notConfigured`.
- [ ] **Step 7: Commit** `feat: server reads backup status from the read-only backup volume (GET /api/backups/status)`.

### Task 2: `backupStale` events and the job

**Files:**
- Modify: `src/settingsSchema.js` (`NOTIFY_BACKUP_STALE = 'notifyBackupStale'`, schema entry `isBool`), `src/notificationsCore.js` (`NOTIFICATION_TYPES` + prefs + `computeBackupEvents`), `server/src/jobs/notifications.js`
- Test: `tests/unit/notificationsCore.test.js`, `server/test/notificationsJob.test.js`

**Interfaces:**
- Consumes: Task 1 `backupStatusFromEnv(now)`.
- Produces: `export function computeBackupEvents(status, prefs, now, serverStartedAt) -> { events, activeEpisodes }`; `getNotificationPrefs(settings).backupStale: boolean` (default true); `checkNotificationsForUser(userId, now, log, backupStatus?)` (the status computed once per run by the job and passed in).

- [ ] **Step 1: Failing Jest tests** (`describe('backupStale')`): stale → one event `{ type: 'backupStale', episodeKey: 'backupStale', dedupeKey: 'backupStale|2026-11-15', params: { state: 'stale', newestAt, maxAgeHours: 26 } }` and `activeEpisodes` contains `'backupStale'`; missing with server up 27 h → event; missing with server up 2 h → no event and no active episode; ok → none; notConfigured → none; pref off → none; null status → none; default prefs include `backupStale: true`.
- [ ] **Step 2: Failing server job tests:** a stale status passed in creates one `backupStale` row per user; a second run creates none (open episode); an ok status resolves it; status read throwing still runs the user's other alerts (job logs a warning); email-only channel with email unconfigured stores `show_in_app=false`.
- [ ] **Step 3: Run, expect FAIL.**
- [ ] **Step 4: Implement.** In the job's `run`, compute the status once (`try { await backupStatusFromEnv(now) } catch → null` with a warning) and pass it to each `checkNotificationsForUser`; merge `computeBackupEvents(status, prefs, now, SERVER_STARTED_AT)` into `events`/`activeEpisodes`. `SERVER_STARTED_AT` = a module-level `new Date()` captured at import.
- [ ] **Step 5: Run Jest + server suite, expect PASS.**
- [ ] **Step 6: Commit** `feat: backupStale notification raised by the hourly job`.

### Task 3: Notification type registrations (bell, page, filter, email, toggle, i18n)

**Files:**
- Modify: `src/notificationsCenter.js` (ICONS, message, `notificationTargetPage`), `src/notificationsPage.js` (ICONS, view target), `src/notificationsFilter.js` (`CATEGORY_BY_TYPE.backupStale = 'backup'`, `notificationViewTarget` → `{ page: 'settings', settingsPage: 'backup' }`), `src/settingsSchema.js` (`NOTIFY_FILTER_TYPES` + `'backup'`), `src/notificationSettings.js` (toggle row), `index.html` (toggle markup, filter option), `server/src/email/templates/notificationEmail.js`, `src/locales/en.js|es.js|pl.js`, `tests/features/i18n_render_support.py` (fixtures)
- Test: `tests/unit/notificationsFilter.test.js`, `server/test/emailTemplates.test.js`, existing render-guard tests

**Interfaces:**
- Consumes: Task 2 type and pref names.
- Produces: clicking a `backupStale` notification (bell or page) calls `openSettings(app, { page: 'backup' })` (lazy route via the existing Settings open path, never `history.pushState`).

- [ ] **Step 1: Failing tests:** filter maps `backupStale` → `backup` and `typesForCategory('backup')` → `['backupStale']`; `notificationViewTarget(backupStale)` → `{ page: 'settings', settingsPage: 'backup' }`; email template renders "Backups have stopped" with the UTC date for stale and "No server backup was found" for missing; `isAllowedSetting('notifyFilterType', 'backup')` true.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** all registrations; locale keys `notify.msg.backupStale.stale` ("Server backups have stopped: the newest is from {date}"), `notify.msg.backupStale.missing` ("No server backup was found"), `settings.notify.backupStale` (toggle label "Server backups stop or go missing"), filter label key; es/pl real translations. Add render-guard fixtures for both states (seeded and empty runs).
- [ ] **Step 4: Run Jest, server suite, and `pytest tests/features/test_i18n_render_guard*.py tests/features/test_notification*.py` against a scratch stack; expect PASS.**
- [ ] **Step 5: Commit** `feat: backupStale in the bell, notifications page, filters, email and Settings toggle`.

### Task 4: Settings → Backup & Restore "Server backups" section

**Files:**
- Create: `src/backupStatusSection.js` (lazy: loaded when the Backup page opens), `tests/features/test_backup_status_section.py`
- Modify: `index.html` (section markup above the JSON export), `src/settingsNav.js` or the Backup page open hook (load + render), `src/lazyModules.js` / `src/appFeatures.js` if routed lazily, `styles.css` (badge classes, no nesting), locales, `.github/workflows/ci.yml` (shard), `sw.js` only if statically imported

**Interfaces:**
- Consumes: `GET /api/backups/status` (Task 1 shape).
- Produces: `renderBackupStatus(app) -> Promise<void>` filling `#serverBackupStatus`.

- [ ] **Step 1: Failing Playwright tests** (`app_page_no_sw` + `page.route('**/api/backups/status', ...)`): `ok` shows badge text "OK" without the warning class; `stale` shows "Stale", the warning class, the newest time and "38 hours ago" from `ageMinutes: 2280` even when `modifiedAt` is far older (Review Focus 1); `missing` shows the check-the-container hint; `notConfigured` shows the managed-database text and no warning class; a 500 and an HTML 200 both show the error text and no stale values from an earlier render (Review Focus 3); the section is a labelled region and passes the existing axe helper.
- [ ] **Step 2: Run, expect FAIL** (against a scratch stack, one pytest process).
- [ ] **Step 3: Implement** the section, badge (text + class), `t()` strings, date via the cached formatter, size via a small `formatBytes`, 401 via `requestLogin(app)`, every body read. Add the file to a CI shard by measured time.
- [ ] **Step 4: Run, expect PASS;** run `tests/ui/test_phone_polish.py`-style contrast check on the badge colours with `contrast_utils.py`.
- [ ] **Step 5: Commit** `feat: Server backups section in Settings, Backup & Restore`.

### Task 5: Docs, version, PR

**Files:**
- Modify: `DEPLOYMENT.md`, `server/README.md`, `.env.example` (`BACKUP_DIR` note), `CHANGELOG.md`, `src/utils.js`, `sw.js`, `src/ui.js` (`WHATS_NEW_ENTRIES`)

- [ ] **Step 1: Docs** per spec §6: the Settings section and alert; off-host copies (rclone recipe copying `myfinances-*.dump` from `docker compose cp`/a volume mount on a schedule; restic recipe); restore test (`tools/backup-drill.sh` against a scratch stack, plus the manual recipe); managed override + bundled backup → `BACKUP_DIR=/backups`.
- [ ] **Step 2: Version** 8.25.0 everywhere; What's New item; run `pytest tests/features/test_versioning.py tests/features/test_whats_new.py tests/features/test_pwa.py tests/features/test_community_files.py tests/features/test_backup_service.py` (PASS; `test_pwa` browser tests need the stack).
- [ ] **Step 3: Whole-branch review** (fresh reviewer), fix Critical/Important test-first.
- [ ] **Step 4: Commit, push, PR** (`Closes #582`); when CI is green, merge.
