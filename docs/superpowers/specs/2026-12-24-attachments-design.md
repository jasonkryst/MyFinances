# Attachments on records (#934): design

## Why

Receipts, medical bills for HSA reimbursement, loan agreements, statement PDFs and closing disclosures live in a separate folder today, and the link to the record is lost. The app should keep the paper trail with the record, on the user's own server, and back it up with everything else.

## Goals

- Attach files to **manual transactions, posted rows, debts, accounts and reconciliations** (all five in v1; owner decision).
- Types: JPEG, PNG, WebP, HEIC, PDF. Max 10 MB per file and a 1 GB per-user quota, both configurable.
- Each record shows a paperclip with a count. A dialog lists the attachments (thumbnail, name, size, date) with Download and Delete. On phones, "Add" opens the camera.
- Files are stored on a named Docker volume. Backups, the pre-update backup and restores include them. A database restored without its files shows "file missing" and never crashes.
- The full export can include attachments as a zip, and import reads that zip.

## Non-goals (v1)

- No editing, renaming or annotating files, no OCR, no SVG or Office documents.
- No HEIC conversion. HEIC is stored as uploaded and shows a file icon instead of a thumbnail; download works (owner decision).
- Read-only API tokens cannot reach attachments (`TOKEN_DENIED_PATHS`).
- No sharing links.

## Anti-goals

- **Never serve an uploaded file in a way that can run in the app's origin.** A hostile PDF must not be able to run script against the session.
- **Never trust the file name, the extension or `Content-Type`.**
- **Never leave GPS location in a stored photo.**
- **Never lose files on an update or a restore.**

## Owner decisions (2026-12-24)

1. **HEIC:** accepted with no preview.
2. **GPS:** stripped by our own server code. We remove the metadata blocks and do not re-encode, so no image library is added.
3. **Zip export:** the server streams it, using a small, well-known library. Import reads it on the server.
4. **Scope:** all five record types.

## Approaches considered

- **Storage:** a Docker volume (decided in the issue) versus bytea in Postgres. Postgres would bloat every dump and every backup's time. The volume keeps the database small, but needs its own backup step.
- **GPS stripping:** our own block-level strip (chosen), re-encoding with sharp, or a canvas redraw in the browser. The browser option can't be enforced for API uploads.
- **Zip:** streamed by the server (chosen) or built in the browser (JSZip). The browser has to hold every file in memory.

## Data

**Table `attachments`** (new migration):
- `id`, `user_id` (FK users, CASCADE), `owner_type`, `owner_id`.
  - `owner_type` is `manualTransaction`, `postedTransaction`, `debt`, `account` or `reconciliation`, enforced by a CHECK.
  - `owner_id` is an integer, not a foreign key, because there are five parent tables.
- `file_name` (sanitized display name, at most 120 characters), `mime` (from the sniff), `size`, `sha256`.
- `storage_key` (a uuid), `created_at`, `row_version`.
- Indexes: `(user_id, owner_type, owner_id)` and a unique index on `storage_key`.

**Files** go under `ATTACHMENTS_DIR` (default `/data/attachments`) in a folder layout a person can browse (owner decision, 2026-12-24): `<user>/<yyyy>/<mm>/<dd>/<name>-<attachmentId>.<ext>`, for example `jason-3/2026/12/24/receipt-costco-142.jpg`.
- `<user>` is a slug of the sign-in email's local part plus the user id.
- The date is the record's own date (manual transaction, posted row, reconciliation), or else the upload date.
- `<name>` is a slug of the uploaded name without its extension (`a-z`, `0-9`, `-`, at most 40 characters, `file` when empty).
- `<ext>` comes from the sniffed type: `jpg`, `png`, `webp`, `heic` or `pdf`.

Every part is built on the server, and the slugs allow only `a-z0-9-`, so no uploaded name can steer a path. The attachment id makes each name unique. The relative path is stored in the row (`storage_path`, unique), so renaming a user or editing a record's date never orphans a file. Files are not moved when that happens.

**Ownership:** on upload, the owner record must belong to the user. The check reads that owner type's table for `(id, user_id)`; a miss is a 404.

**Cascade:**
- Deleting an owner record deletes its attachment rows and files. The server's delete path for each of the five resources calls one shared `deleteAttachmentsFor(userId, ownerType, ownerIds)`.
- The client's `resourceDeletion.js` learns that attachments are children of those parents.
- A nightly job (`JOBS` registry, idempotent) removes files with no row, and rows whose owner is gone.

## Server API

All routes are custom routes with rate limiters, and each gets a `CUSTOM_OPERATIONS` entry with its error codes in `KNOWN_ERROR_CODES`.

**`POST /api/attachments?ownerType=&ownerId=`** (multipart, one file per request)
1. The upload is streamed with **busboy** to `ATTACHMENTS_DIR/.tmp/<uuid>`. The size cap is enforced while streaming (413 `FILE_TOO_LARGE`).
2. The server sniffs the magic bytes:
   - JPEG `FF D8 FF`
   - PNG `89 50 4E 47 0D 0A 1A 0A`
   - WebP `RIFF....WEBP`
   - HEIC `....ftyp` with brand heic/heix/mif1/msf1/heim/heis/hevc/hevx
   - PDF `%PDF-`
   - Anything else is a 415 `UNSUPPORTED_FILE_TYPE`. The client's `Content-Type` and extension are ignored.
3. The server checks the quota (413 `QUOTA_EXCEEDED`).
4. It strips metadata (below), computes sha256, then renames the file into place and inserts the row in one step. On any failure the temp file is removed.

The response is the attachment row: id, name, mime, size, date, and `hasThumbnail` (true for JPEG, PNG and WebP).

**`GET /api/attachments?ownerType=&ownerId=`** lists one record's attachments. **`GET /api/attachments/summary`** returns `{ ownerType: { ownerId: count } }` for the paperclips, in one query per page load rather than one per record.

**`GET /api/attachments/:id`** downloads a file. It sends:
- `Content-Type` from the sniff
- `Content-Disposition: attachment; filename*=UTF-8''<encoded>`
- `X-Content-Type-Options: nosniff`
- `Content-Security-Policy: sandbox; default-src 'none'`
- `Cache-Control: private, no-store`

A missing file returns 410 `FILE_MISSING`, which the client shows as "file missing". Another user's id returns 404.

**`GET /api/attachments/:id/thumbnail`** serves the same bytes inline for JPEG, PNG and WebP only, with the same nosniff and sandbox headers. The client draws it as `<img src="blob:…">` from a fetched Blob, so the CSP `img-src` gains `blob:`, in `index.html` and `nginx.conf` together.

**`DELETE /api/attachments/:id`** removes the row, then the file.

**`GET /api/attachments/usage`** returns `{ used, quota, maxFile }` for Settings.

**nginx:** `client_max_body_size` is raised only on `/api/attachments` (max file plus 1 MB). The rest keeps today's limit.

**Read-only tokens:** `/api/attachments` joins `TOKEN_DENIED_PATHS`.

**Audit log:** an attachments entry (insert and delete, with the name and owner, never contents) in `AUDITED_TABLES`/`AUDIT_TABLE_ORDER`, with `history.table.attachments`. Restore from history is not offered; the history row is read-only.

## Metadata strip (`server/src/imageMetadata.js`, pure, unit- and mutation-tested)

- **JPEG:** drop APP1 segments (Exif and XMP), APP13 (IPTC) and COM. If the Exif held an Orientation other than 1, insert a minimal Exif APP1 holding only that Orientation tag, so photos keep their rotation.
- **PNG:** drop the `eXIf`, `tEXt`, `zTXt` and `iTXt` chunks (XMP lives in `iTXt`).
- **WebP:** drop the `EXIF` and `XMP ` RIFF chunks, clear the matching VP8X flags and fix the RIFF size.
- **HEIC (builder's call, flagged for the owner):** HEIC keeps Exif as an item inside the ISOBMFF `meta` box. We find it through `iinf`/`iloc` and **zero that item's bytes in place**. The length is unchanged, so every offset stays valid. If the box layout can't be parsed, the upload is refused (415) rather than stored with GPS.
- **PDF:** stored as is. PDFs rarely carry location, and rewriting them is out of scope.

A malformed image is refused, never stored half-stripped.

## Client

- **`src/attachments.js`** is lazy. It holds the dialog, upload, thumbnails and delete with Undo. Undo is limited to re-uploading: the file is held in memory until the toast closes.
- A paperclip button with a count appears on rows in:
  - manual transactions and posted rows (Ledger)
  - debt cards
  - account cards
  - reconciliation history
- The counts come from `GET /api/attachments/summary`, loaded with the boot state and refreshed after uploads and deletes.
- **The dialog** is `#attachmentsModal`. It closes on Escape, adds no history entry, calls `makeBackgroundInert`, and every button names its file.
- **Upload** uses `<input type="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" capture="environment">`. Several files are uploaded one request each, with at most 2 at a time.
- **Settings** shows storage used, the quota and the max file size.
- Strings go in en/es/pl, What's New gets an entry under the next minor, and `features.md`, `DEPLOYMENT.md` and `CLAUDE.md` get rules.
- Financial data never goes in browser storage, and neither do files.

## Backups and restore

- **Compose:** a named volume `attachments-data` is mounted read-write on the server at `/data/attachments`. The server stays read-only otherwise and runs as `node`; the volume is chowned at image build or start. The volume is also mounted read-only in `backup` and `pre-update-backup`. No relative bind mounts (Portainer).
- **`docker-backup.sh`** writes `myfinances-<ts>-<label>.attachments.tar` beside each dump, with the same retention. With an empty directory it writes an empty tar.
- **`restore-dump.sh <dump> [attachments.tar]`** restores both. Without the tar it warns and leaves the existing files alone. Records whose files are gone show "file missing".
- **The CI restore drill** (`test-backup-restore`) uploads a file, backs up, wipes, restores, then downloads the file and compares its sha256.
- **`DEPLOYMENT.md`** gets a section on the volume, its backup and restore, and disk sizing.

## Export and import with attachments

- The full export gets an "Include attachments" checkbox. When it is checked, the browser POSTs its export JSON to **`POST /api/export/zip`**. The server streams back a zip built with **yazl**:
  - `data.json`
  - `attachments.json`: one row per attachment, with owner type, owner id, name, mime, sha256 and path in the zip
  - `attachments/<id>`
  - The body is size-limited and rate-limited.
- Import accepts a `.zip`:
  1. The browser uploads it to **`POST /api/import/zip`**.
  2. The server reads it with **yauzl**, without extracting to disk by name, and refuses entries outside the expected names (zip-slip). It caps the total uncompressed size at the user's free quota, and the entry count.
  3. It runs the same `runImport` on `data.json`.
  4. It writes each attachment through the same upload pipeline (sniff, strip, quota), relinking owners through the id maps `runImport` now returns: `idMaps: { account, debt, manualTransaction, postedTransaction, reconciliation }`.
- An attachment whose owner did not import is skipped with a warning. Replace mode removes existing attachments first; merge mode adds.

## Security summary

- **Paths:** no user input reaches a path, and zip entries are checked by name.
- **Contents:** files are typed by magic bytes, and downloads are sandboxed with a forced download. SVG and HTML are never accepted.
- **Access:** a user can only reach their own attachments, and another user's id is a 404. Read-only tokens are denied. Every route is rate-limited.
- **Privacy:** GPS is stripped. Names are sanitized and are never used as paths.
- **Dependencies:** busboy, yazl and yauzl. All three are small, widely used and have no native code. Dependabot covers them, and they release as `fix(deps)`.

## Left to the builder

Exact rate-limit numbers, thumbnail sizing (CSS only, no server resize), the button placement in each row, and the job's schedule (nightly, like the others).
