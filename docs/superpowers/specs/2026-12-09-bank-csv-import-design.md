# Bank CSV import and matching: design

Status: draft for owner approval, 2026-12-09. Issues #269 (full bank CSV import pipeline, with #260 folded in) and #814 (posted transactions stage 5, bank rows match and post occurrences). Builds on the posted-transactions design (`docs/superpowers/specs/2026-12-07-posted-transactions-design.md`), whose `bankRef` column and "un-post of a bank-matched row is refused" rule this design uses.

## Intent

The owner clears items daily and wants the app's posted balance to match the bank. A bank statement CSV should do most of that work: rows that correspond to a projected bill, income or transfer post it at the bank's date and amount; everything else is recorded as an actual so the balance is right. The owner chose the safest option for every open question, so the rule throughout is: **write nothing until the owner confirms a preview, never guess, and keep as little bank data as possible.**

## Goals

- Import a bank CSV for one account: choose the file, map the columns, preview, confirm.
- Skip rows already imported, and say how many.
- Match a row to a projected occurrence only when exactly one fits, and post it with `bankRef` set.
- Re-importing the same file changes nothing.
- A saved column mapping per account makes the second import one click.

## Non-goals

- OFX/QFX (a later issue, after the CSV path is proven), automatic or scheduled imports, bank connections or aggregators, rule-based categorisation, splitting one bank row across several items.
- Keeping the file, or any description text, on the server.

## Anti-goals

A wrong match that silently changes a balance. A second copy of a bill (one projected, one imported). Bank descriptions (merchant names, memo text) persisting in the database, the audit log or the server logs.

## Constraints

- Vanilla ES modules, no parsing library, no build step. Pure logic in modules that import no DOM, network, `ui.js`, `postgresSync.js` or `settings.js` (the pure-module rule in `CLAUDE.md`).
- Every persisted field has a sanitizer, a migration and a route `columns` entry. A write goes through the shared `insertRecord` functions so audit, ownership and validity run. A bulk write is one request in one transaction (the `POST /api/import` pattern).
- Strict CSP, `escapeHtml` for anything shown, no `prompt()`/`confirm()`, new overlays close on Escape, every string through `t()` in en/es/pl.
- A new migration number must be higher than the newest on `main` at merge time.

## Approaches considered

1. **Parse in the browser, server stores only keyed hashes (chosen).** The file never leaves the device. The import request carries the confirmed rows (date, amount, description) once; the server derives a fingerprint, writes records, and discards the description. Least data kept, one place for dedup, works from any device.
2. **Upload the file to the server and parse there.** Rejected: puts the whole statement in a request and on disk for no benefit, and needs a server CSV parser.
3. **Fingerprints kept only in the browser.** Rejected: dedup would silently fail on a second device or after clearing site data, giving duplicate transactions, which is the worse failure.

## Decisions (the safest option each time)

- **Fingerprint** = HMAC-SHA-256 under a server-side secret of `accountId | date | signed cents | description digest | n`. The description never reaches the server: the browser sends the first 32 hex characters of the SHA-256 of the normalised description, and `n` is the occurrence number of that identical row within the file (so two real $4.50 coffees on one day both import, and the same file re-imported yields the same hashes). A leaked database alone cannot be brute-forced back to merchant names. Only the hex hash is stored.
- **Unmatched rows** become manual one-off transactions with a **generic name** (the account's name plus "bank import") and no memo, so no description is stored. The review step shows the real description from memory only, so the owner can rename a row before confirming or later.
- **Matching** uses the same account, an exactly equal signed amount in cents, and a date within 3 days of the occurrence's scheduled date. A row with exactly one candidate, where that candidate is wanted by no other row, is a match. Anything else (two candidates, two rows wanting one occurrence, an already-posted occurrence) is **ambiguous** and is never auto-matched: it is listed for the owner to resolve or import as a new transaction.
- **Nothing is written until the owner presses Import** on a preview that shows counts (matched, new, duplicates skipped, unreadable) and lets any row be unticked.
- **Un-post of a bank-matched row is refused** by the server (409) until the match is removed. "Remove match" clears `bankRef` and keeps the fingerprint, so a later re-import still skips that bank row.
- **Dates and amounts are never guessed when ambiguous.** `03/04/2026` needs the owner to pick day-first or month-first in the mapping step; the preview shows the parsed date. A row that does not parse is listed as unreadable and not imported.
- **Limits:** 5 MB file, 5,000 rows per import, one account per import.
- **Mapping profile** is stored on the account (a `bankImportProfile` field: header names, date format, sign convention, delimiter, skipped lines; no data), so it is remapped and cascade-deleted with the account and needs no settings schema entry. It is added in stage 3 with the UI that uses it, because a new account field touches the account sanitizer, route, import and export.

## Data model

- Table `bank_import_fingerprints`: `id`, `user_id`, `account_id` (FK `accounts`, `ON DELETE CASCADE`), `fingerprint` text, `outcome` (`posted`, `manual`, `dismissed`), `target_id` (the posted or manual row, no foreign key), `imported_at`. Unique `(user_id, account_id, fingerprint)`. No amounts, dates or text.
- `posted_transactions.bankRef` (already exists, unused): set to the fingerprint of the matched row.
- `accounts.bank_import_profile` jsonb, nullable.
- The fingerprint table is not a CRUD resource and is **not exported**: its hashes are keyed to this server's `BANK_IMPORT_KEY`, so a restore elsewhere could not use them. Restoring a backup therefore forgets which bank rows were imported (matched rows keep their `bankRef`). The table cascades from the account and the user, so Clear All Data and account deletes need no extra step.

## Flow

1. **File and mapping.** Entry from the Ledger toolbar and the Reconciliation page. Drag-and-drop or picker; choose the account; map date, description and amount, or separate debit and credit columns; choose date format and sign convention; pre-filled from the account's saved profile.
2. **Preview.** The first rows as parsed, plus counts. Unreadable rows are flagged.
3. **Import.** One request (`dryRun: true` answers the preview and writes nothing). Server, in one transaction: derive fingerprints, skip those already stored, recompute matches against the server's own occurrences so the browser cannot force a match, post matches through the posted-rows insert path with `bankRef`, create manual transactions for the rest, store fingerprints. Response: counts and the ids it created.
4. **Result and review.** Counts, then the ambiguous and unmatched rows with choices: import as new, link to a listed occurrence, or dismiss (stores a `dismissed` fingerprint, so it is not offered again).

## Security and privacy

- The request body (rows) is never logged and never written to the audit log. Audit rows come only from the shared insert paths and hold the generic name, amount and date.
- Rate-limited like other write routes; body size capped; all fields sanitized again on the server; a row's account must belong to the user.
- The HMAC secret is the server environment variable `BANK_IMPORT_KEY` (32 characters or more). It is **required to use the import, not to start the server**: without it `POST /api/bank-import` answers 503 and the app says how to enable it, so an upgrade never breaks an existing deployment. `setup.sh` and `setup.ps1` generate it for new installs. Rotating it only costs re-import dedup, never data.
- File contents are treated as text: parsed with a small RFC 4180 parser (quotes, embedded newlines, BOM, delimiter detection), nothing is evaluated, and every displayed value goes through `escapeHtml` or `textContent`.

## Staged rollout (each stage shippable, each with tests, version, CHANGELOG, What's New as `CLAUDE.md` requires)

1. **Pure cores** (invisible): CSV parser, mapping and normalisation (dates, amounts, debit/credit), fingerprint input normalisation, and the matcher. Jest plus Stryker scope, with floors derived from a CI artifact.
2. **Server:** migration, `bank_import_fingerprints`, the account profile column, `POST /api/bank-import` (dedup, match, post, create), the un-post refusal, import/export and cleanup. Server tests; no UI yet.
3. **Import UI with matching** (the user-visible release, closes #814): modal steps 1 to 3, result summary, "Remove match", saved profile, Playwright tests with sample bank files.
4. **Review of ambiguous and unmatched rows** (closes #269): link, import as new, dismiss.

OFX/QFX is filed as a follow-up once stage 3 has run against real statements.

## Test plan (highlights)

- Parser: quotes, embedded commas and newlines, BOM, semicolon delimiter, ragged rows, empty file, oversize file.
- Dates and amounts: ambiguous `dd/mm` refused until chosen, parentheses and trailing minus negatives, thousands separators, debit/credit columns, a row with both filled.
- Dedup: same file twice imports nothing new and reports the count; two identical rows in one file both import; a different account with the same row imports.
- Matching: exact amount and date, ±3 days boundary (3 matches, 4 does not), amount off by one cent, two candidates, two rows for one occurrence, an already-posted occurrence, a deleted source.
- Safety: nothing is written before Import; a server failure writes nothing (transaction); un-post of a matched row is refused and succeeds after "Remove match"; no description appears in the database, the audit log or the logs (asserted in a server test).

## Left to the builder

Column and class names, the exact normalisation of descriptions before hashing, preview paging, the layout of the review list, and the exact error copy.
