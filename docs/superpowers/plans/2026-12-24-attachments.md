# Attachments on records (#934) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Attach receipts and documents (JPEG, PNG, WebP, HEIC, PDF) to manual transactions, posted rows, debts, accounts and reconciliations, stored on a Docker volume, covered by backups and the export.

**Architecture:** A server-only file store (`server/src/attachments/`) behind custom `/api/attachments` routes: busboy streams uploads to a temp file, a pure sniffer types them by magic bytes, a pure stripper removes location metadata, then the file is renamed into `<ATTACHMENTS_DIR>/<userId>/<uuid>` and a row is inserted. A lazy client module draws the paperclips and the dialog. Backups tar the volume beside each dump; the zip export/import is streamed by the server with yazl/yauzl.

**Tech Stack:** Node/Express 5, PostgreSQL (node-pg-migrate), busboy, yazl, yauzl, vanilla ES modules, Playwright, node:test, Jest.

**Spec:** docs/superpowers/specs/2026-12-24-attachments-design.md

## Global Constraints

- Types: JPEG, PNG, WebP, HEIC, PDF only, typed by magic bytes; `Content-Type` and file names are never trusted; SVG/HTML never accepted.
- Limits: `ATTACHMENTS_MAX_MB` default 10, `ATTACHMENTS_QUOTA_MB` default 1024, `ATTACHMENTS_DIR` default `/data/attachments`.
- Folder layout (owner decision): `<emailLocalSlug>-<userId>/<yyyy>/<mm>/<dd>/<nameSlug>-<attachmentId>.<ext>`; slugs `a-z0-9-` only (name ≤ 40, `file` when empty), ext from the sniffed type, date = the record's date or the upload date; the relative path is stored in `storage_path`.
- Downloads: `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, `Cache-Control: private, no-store`.
- Another user's attachment is 404. `/api/attachments` joins `TOKEN_DENIED_PATHS`. Every route has a rate limiter, a `CUSTOM_OPERATIONS` entry and its codes in `KNOWN_ERROR_CODES`.
- GPS never stored: JPEG/PNG/WebP metadata blocks removed without re-encoding (JPEG keeps Orientation); HEIC Exif item zeroed in place, refused (415) if unparsable.
- Owner types: `manualTransaction`, `postedTransaction`, `debt`, `account`, `reconciliation`.
- Named volume only (no relative bind mounts: Portainer).
- Project rules (CLAUDE.md): strings in en/es/pl, escapeHtml for innerHTML, no inline styles, new overlay closes on Escape with no history entry, 44px phone targets, lazy module through `lazyModules.js`, `sw.js` precache, What's New under the next unshipped minor, migration number above main's newest.

## Review Focus

1. **A file whose bytes lie** (a `.jpg` that is HTML, a PDF named `.png`, a polyglot starting `%PDF-` with HTML after): stored only if the sniff passes, and always downloaded as an attachment under a sandbox CSP — test in Task 2 (`test_html_named_jpg_refused`, header assertions on every download).
2. **An upload that dies half-way** (client aborts, over the size cap mid-stream, quota exceeded): no temp file, no row, no partial file left — test in Task 2 (`abort leaves no temp file`, `over cap 413 and temp removed`).
3. **The owner record is deleted, directly or by a cascade** (account delete cascades its posted rows): the files go too, at once for a direct delete and by the nightly job for a cascade — test in Task 3.
4. **A restore without the files** (an old dump, or the tar lost): the records list "file missing", download is 410, the app keeps working — test in Task 4 (drill) and Task 6 (browser).
5. **A crafted zip on import** (`../` names, absolute paths, a zip bomb, 100 000 entries): refused before anything is written — test in Task 5.

---

### Task 1: File typing and metadata strip (pure)

**Files:**
- Create: `server/src/attachments/fileType.js`, `server/src/attachments/imageMetadata.js`
- Test: `server/test/attachmentFileType.test.js`, `server/test/imageMetadata.test.js` (fixtures built in the test from bytes; a tiny real JPEG with GPS and Orientation 6, PNG with `eXIf`/`iTXt` XMP, WebP VP8X with EXIF+XMP, a minimal HEIC `ftyp`+`meta`(`iinf` with an `Exif` item, `iloc`) built by a helper in the test)

**Interfaces:**
- Produces: `sniffFileType(buf: Buffer) -> 'image/jpeg'|'image/png'|'image/webp'|'image/heic'|'application/pdf'|null` (reads at most the first 64 bytes; HEIC brands heic, heix, mif1, msf1, heim, heis, hevc, hevx); `stripImageMetadata(buf: Buffer, mime: string) -> Buffer` (returns the stripped bytes; PDF returned unchanged; throws `Error` with `code = 'UNPARSABLE_IMAGE'` on a malformed image); `THUMBNAIL_TYPES = ['image/jpeg','image/png','image/webp']`.

- [ ] **Step 1: Write the failing tests.** `sniffFileType`: each type's magic bytes → its mime; `<html>`, `<svg`, `GIF89a`, empty and 3-byte buffers → null; `RIFF....WAVE` → null; `ftypisom` → null. `stripImageMetadata`: the GPS tag bytes (`GPS` IFD tag 0x8825) are gone from the JPEG output, output still starts `FF D8` and ends `FF D9`, Orientation 6 survives in a minimal APP1, a JPEG with Orientation 1 has no APP1 at all, APP13 and COM removed; PNG output has no `eXIf`/`tEXt`/`zTXt`/`iTXt` chunk and every remaining chunk CRC is valid; WebP output has no `EXIF`/`XMP ` chunk, VP8X flags bits for EXIF (0x08) and XMP (0x04) cleared, RIFF size = length − 8; HEIC output is the same length with the Exif item's extent all zero bytes and every other byte unchanged; a truncated JPEG / PNG with a bad length / HEIC with no `iloc` throws `UNPARSABLE_IMAGE`.
- [ ] **Step 2: Run** `cd server && node --test test/attachmentFileType.test.js test/imageMetadata.test.js` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement both modules.** Segment/chunk walkers over the Buffer; no dependency. JPEG minimal APP1 for Orientation: `Exif\0\0` + TIFF header `MM\0*\0\0\0\x08` + one IFD entry (tag 0x0112, type 3, count 1, value) + next-IFD 0.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Mutation scope.** If `tools/strykerScope.mjs` covers `server/src`, scope `sniffFileType` and `stripImageMetadata` with placeholder floors; otherwise ledger a ruling that server pure modules are outside Stryker.
- [ ] **Step 6: Commit** `feat(server): type uploads by magic bytes and strip photo location (#934)`.

### Task 2: Store, table and routes

**Files:**
- Create: `server/migrations/<next>_add-attachments.js` (number above main's newest), `server/src/attachments/store.js`, `server/src/routes/attachments.js`
- Modify: `server/package.json` (busboy), `server/src/apiRoutes.js` (mount `/attachments`), `server/src/openapi.js` (`CUSTOM_OPERATIONS`, `KNOWN_ERROR_CODES`: `FILE_TOO_LARGE`, `UNSUPPORTED_FILE_TYPE`, `QUOTA_EXCEEDED`, `FILE_MISSING`, `UNPARSABLE_IMAGE`), `server/src/auth/apiTokens.js` (`TOKEN_DENIED_PATHS`), `server/src/auditLog.js` (`AUDITED_TABLES`), `src/changeHistoryCore.js` (`AUDIT_TABLE_ORDER`, read-only config), `nginx.conf` (`location /api/attachments` with `client_max_body_size 11m`), `server/test/testDb.js` (TRUNCATE), `server/test/migrations.test.js`, `history.table.attachments` in en/es/pl
- Test: `server/test/attachments.test.js`

**Interfaces:**
- Consumes: Task 1's `sniffFileType`, `stripImageMetadata`, `THUMBNAIL_TYPES`.
- Produces: `OWNER_TABLES = { manualTransaction: 'manual_transactions', postedTransaction: 'posted_transactions', debt: 'debts', account: 'accounts', reconciliation: 'reconciliations' }`; `store.saveUpload({ userId, ownerType, ownerId, tempPath, fileName, db }) -> row`; `store.deleteAttachmentsFor(userId, ownerType, ownerIds: number[], db) -> number`; `attachmentPath({ userId, email, recordDate, fileName, id, mime }) -> string` (relative, pure), `store.filePath(storagePath) -> string` (absolute, refuses anything that resolves outside `dir`); `store.usage(userId, db) -> { used, quota, maxFile }`; `store.attachmentConfig() -> { dir, maxBytes, quotaBytes }` read from the env each call (tests set it). Row shape to the client: `{ id, ownerType, ownerId, fileName, mime, size, createdAt, hasThumbnail }`. Routes: `POST /api/attachments?ownerType&ownerId`, `GET /api/attachments?ownerType&ownerId`, `GET /api/attachments/summary`, `GET /api/attachments/usage`, `GET /api/attachments/:id`, `GET /api/attachments/:id/thumbnail`, `DELETE /api/attachments/:id`.

- [ ] **Step 1: Write the failing tests** (supertest-style with the existing helpers; `ATTACHMENTS_DIR` set to a temp dir per test file): upload a JPEG with GPS → 201, file on disk has no GPS bytes, row has sha256 of the stored bytes, `fileName` sanitized (`../../evil<script>.jpg` → no `/`, `<`, `>`), path on disk is `<dir>/<emailslug>-<userId>/<yyyy>/<mm>/<dd>/<nameslug>-<id>.<ext>` with the record's date (a manual transaction dated 2026-03-05 lands in `2026/03/05`) and a debt's attachment under the upload date; `attachmentPath` unit tests: slugs strip `../`, `/`, `\`, NUL, dots and unicode, cap at 40, fall back to `file`; ext follows the mime, never the name; HTML named `.jpg` → 415 and no file, no row (`test_html_named_jpg_refused`); 11 MB → 413 `FILE_TOO_LARGE`, no file in `.tmp`; quota 1 MB with 0.9 MB used and a 0.2 MB upload → 413 `QUOTA_EXCEEDED`; aborted request → no temp file left; ownerId of another user's debt → 404; unknown ownerType → 400; list returns only that record's rows; summary returns `{ debt: { "<id>": 2 } }`; download headers equal the Global Constraints values exactly and `Content-Disposition` has `filename*=UTF-8''`; thumbnail of a PDF → 404, of a PNG → 200 inline with the same nosniff/sandbox headers; another user's id → 404 on GET, thumbnail and DELETE; file removed from disk then GET → 410 `FILE_MISSING`; DELETE → 204, row and file gone, audit row written with name, never contents; usage numbers; a read-only API token → 403 on every attachments route; rate limiter returns 429 after its max.
- [ ] **Step 2: Run** `npm test -- test/attachments.test.js` against the test Postgres — Expected: FAIL.
- [ ] **Step 3: Implement.** Migration per spec (CHECK on `owner_type`, indexes `(user_id, owner_type, owner_id)` and unique `storage_key`, `row_version`, MIGRATION SAFETY NOTE: rollback drops rows, files stay on the volume). Upload: busboy with `limits: { files: 1, fileSize: maxBytes }`, stream to `<dir>/.tmp/<uuid>`, on `limit` → 413 and unlink; after the stream: read the head, sniff, quota check (`SUM(size)`), strip (whole file in memory is fine at ≤ 10 MB), write stripped bytes to the temp, `fs.rename` to the final path, insert row in a transaction; any failure unlinks. Directories created with mode 0700. Rate limits: upload 30/min, reads 300/min, delete 60/min.
- [ ] **Step 4: Run** the tests, then the full server suite — Expected: PASS, no other test changed (`openapi.test.js`, `apiRoutes.test.js`, `fieldParity` untouched or updated for the new mount only).
- [ ] **Step 5: Commit** `feat(server): attachments API (#934)`.

### Task 3: Cascade and the orphan job

**Files:**
- Modify: `server/src/crudRouter.js` (new option `afterDelete(userId, ids, db)` called after both delete routes commit), the five routes (`manualTransactions.js`, `postedTransactions.js`, `debts.js`, `accounts.js`, `reconciliations.js`) pass `afterDelete: (u, ids, db) => deleteAttachmentsFor(u, '<type>', ids, db)`, `src/resourceDeletion.js` (no change needed if the server cascades; ledger a ruling), `server/src/jobs/index.js` + new `server/src/jobs/attachmentOrphans.js`
- Test: `server/test/attachments.test.js` (cascade), `server/test/jobs.test.js`

**Interfaces:**
- Consumes: `deleteAttachmentsFor`, `OWNER_TABLES`, `filePath`.
- Produces: `attachmentOrphansJob` (`{ name: 'attachmentOrphans', run(db) }`, nightly like the others) removing rows whose owner row no longer exists and files under `<dir>` with no row (older than 1 hour, so an upload in flight is safe), and stale `.tmp` files older than 1 hour.

- [ ] **Step 1: Write the failing tests:** deleting a debt removes its attachment rows and files; bulk `DELETE /api/debts` does too; deleting an account whose posted rows cascade in the database leaves their attachments until the job runs, then the job removes rows and files; the job leaves a file younger than 1 hour; running the job twice changes nothing the second time.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** attachments + jobs tests, then the full server suite — Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): attachments follow their record's delete (#934)`.

### Task 4: Volume, backups and restore

**Files:**
- Modify: `docker-compose.yml` (volume `attachments-data`; server `- attachments-data:/data/attachments`; backup and pre-update-backup `- attachments-data:/data/attachments:ro`), `docker-compose.build.yml` if it lists volumes, `server/Dockerfile` (create `/data/attachments` owned by `node`), `server/scripts/docker-backup.sh` (tar beside the dump: `myfinances-<ts>-<label>.attachments.tar`, same retention, partial-file guard), `server/scripts/restore-dump.sh` and `restore.sh` (optional second argument; without it warn and keep the files), `tools/backup-drill.sh` (upload a file, back up, wipe, restore, download, compare sha256; and a restore with no tar shows 410), `DEPLOYMENT.md` (volume, backup, restore, sizing), `.env.example`/stack variables for the three env vars
- Test: `tools/backup-drill.sh` (CI job `test-backup-restore`), `tests/features/test_release_pipeline.py` or the compose guard tests if they list volumes

**Interfaces:**
- Consumes: Task 2's routes.
- Produces: the tar naming `*.attachments.tar` that the Backups page lists beside its dump (Backups page shows "with files" when present).

- [ ] **Step 1: Extend the drill first**; run it locally (`bash tools/backup-drill.sh`) — Expected: FAIL at the new attachment step.
- [ ] **Step 2: Implement** compose, Dockerfile and scripts.
- [ ] **Step 3: Run** the drill — Expected: PASS; run `tools/ci-local.sh --job test-backup-restore` — Expected: PASS.
- [ ] **Step 4: Commit** `feat: back up and restore attachments with the database (#934)`.

### Task 5: Export and import zip

**Files:**
- Modify: `server/package.json` (yazl, yauzl), `src/importCore.js` (`runImport` returns `idMaps: { account, debt, manualTransaction, postedTransaction, reconciliation }`, old id → new id, empty objects when nothing imported), `server/src/routes/import.js` (new `POST /api/import/zip`), new `server/src/routes/exportZip.js` (`POST /api/export/zip`), `server/src/openapi.js`, `nginx.conf` (`location = /api/import/zip` with `client_max_body_size 1100m`, matching the server's `ATTACHMENTS_IMPORT_MAX_MB` default 1100; `location = /api/export/zip` with 25m, like `/api/import`)
- Test: `tests/unit/importCore.test.js` (idMaps), `server/test/attachmentsZip.test.js`

**Interfaces:**
- Consumes: `store.saveUpload` (zip entries go through the same sniff/strip/quota path from a temp file), `runImport`.
- Produces: zip layout `data.json`, `attachments.json` (`[{ id, ownerType, ownerId, fileName, mime, sha256, path: 'attachments/<id>' }]`), `attachments/<id>`.

- [ ] **Step 1: Write the failing tests:** `runImport` merge and replace return `idMaps` mapping each imported record's old id to its new id; export zip of a user with 2 attachments contains exactly `data.json`, `attachments.json` and 2 entries whose sha256 match; import of that zip into a fresh user recreates both attachments on the new owner ids with identical bytes; an attachment whose owner was skipped is reported as a warning and not written; entries named `../x`, `/etc/x`, `attachments/../../x` → 400 before anything is written; more than 10 000 entries → 400; declared uncompressed total above the user's free quota → 413; an entry whose actual size exceeds its declared size is cut off and refused; replace mode removes the user's existing attachments first.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** yauzl with `lazyEntries`, `validateEntrySizes: true`; read `data.json` (≤ 25 MB) first, run the import, then stream each attachment entry to a temp file and `saveUpload`. Export streams with yazl, `compress: false` for images/PDFs (already compressed).
- [ ] **Step 4: Run** unit + server tests — Expected: PASS.
- [ ] **Step 5: Commit** `feat: export and import attachments in a zip (#934)`.

### Task 6: The page

**Files:**
- Create: `src/attachments.js` (lazy), `tests/features/test_attachments.py` (add to a CI shard)
- Modify: `src/lazyModules.js` (`loadAttachments()` via `loadModule`), `src/storage.js` / boot load (fetch `/api/attachments/summary` into `app.attachmentCounts` after the state loads; not in `POSTGRES_RESOURCE_ENDPOINTS`, which are full collections), `src/liveRefresh.js` `VIEW_STATE_FIELDS` if the field is set by `loadFromPostgres`, `src/ledger.js` (manual and posted rows), `src/debts.js:1109` area, `src/accounts.js:527` area, `src/reconciliation.js` history rows, `src/settings.js` Data page (usage line), `src/dataExport.js` (Include attachments checkbox → `/api/export/zip` download), `src/postgresImport.js` (a `.zip` goes to `/api/import/zip`), `index.html` + `nginx.conf` CSP `img-src 'self' data: blob:`, `styles-pages.css`, `sw.js` precache, en/es/pl (`attach.*`), `tests/conftest.py` `_APP_STATE_KEYS` if needed
- Test: `tests/features/test_attachments.py`

**Interfaces:**
- Consumes: Task 2 routes and row shape, Task 5 endpoints.
- Produces: `attachmentButtonHtml(app, ownerType, ownerId, label) -> string` (paperclip `button[data-attach-owner-type][data-attach-owner-id]` with `aria-label` "Attachments for {label} ({count})", count badge only when > 0), `openAttachmentsDialog(app, ownerType, ownerId, label)` (`#attachmentsModal`: list rows `[data-attachment-id]` with thumbnail `img` for `hasThumbnail` (blob URL revoked on close), file icon otherwise, name, size, date, Download link (`/api/attachments/:id`, `download` attribute) and Delete; "file missing" text when a thumbnail fetch returns 410; `input#attachmentsFile[type=file][multiple][accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"][capture=environment]`; uploads at most 2 at a time; server error codes mapped to `attach.error.*` strings).

- [ ] **Step 1: Write the failing tests** (seed a debt, an account, a manual transaction, a posted row, a reconciliation; upload `set_input_files` with a tiny PNG and a PDF): paperclip count shows 2 after upload and survives a reload; the dialog lists both with a thumbnail only for the PNG; Download response has `content-disposition` attachment; Delete with confirm removes it and the count drops; an HTML file renamed `.png` shows the type error and nothing is added; a stubbed 413 `FILE_TOO_LARGE` (`app_page_no_sw` + `page.route`) shows the size error; a stubbed 410 on a thumbnail shows "file missing"; Escape closes the dialog and Back does not reopen it; every control in the dialog has an accessible name starting with its visible text; phone viewport: paperclip and dialog buttons ≥ 44px; Settings shows usage; export with attachments downloads a `.zip`.
- [ ] **Step 2: Run** `pytest tests/features/test_attachments.py -v` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the new tests, then Jest (first-paint budget, string guards), `test_i18n*`, `tests/security/`, the Ledger/debts/accounts/reconciliation feature files — Expected: PASS.
- [ ] **Step 5: Commit** `feat: attach receipts and documents to records (#934)`.

### Task 7: Docs and release notes

**Files:**
- Modify: `src/whatsNew.js` (next unshipped minor), `docs/architecture/features.md` (entry), `CLAUDE.md` (rules: attachments go only through `store.saveUpload`; downloads keep the sandbox headers; a new owner type needs `OWNER_TABLES`, `afterDelete` and the job), `server/README.md` endpoint list, `DEPLOYMENT.md` (done in Task 4), `SECURITY.md` if it lists the attack surface, `ACCESSIBILITY.md` untouched unless a limitation appears.

- [ ] **Step 1:** Write the entries; run `pytest tests/features/test_whats_new.py tests/features/test_community_files.py -q` — Expected: PASS.
- [ ] **Step 2: Commit** `docs: attachments (#934)`.
