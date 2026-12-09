# Optional TOTP two-factor sign-in: design

Status: draft for owner approval, 2026-12-09. Issue #682. The same rule as the bank import: where a choice trades convenience for safety, the safest option is taken, and anything that could lock the owner out has a documented way back.

## Intent

The app holds a household's whole financial picture, and many self-hosters reach it through a reverse proxy. A phished or reused password is currently full access. An optional second factor (an authenticator-app code, RFC 6238) turns a stolen password into a failed sign-in. It is off until the owner turns it on, and turning it off needs the password and a code.

## Goals

- Enrol from Settings > Security with a QR code and a typed secret, confirm with one code, and receive recovery codes shown once.
- After the password is accepted, sign-in asks for the code (or a recovery code) before any session exists.
- A code cannot be used twice. Wrong guesses are rate-limited per attempt, per address and per account.
- A way back when the phone is lost: recovery codes, and a server-side script for the person with shell access.

## Non-goals

- WebAuthn or passkeys (the issue defers them), SMS or email codes, "remember this device for 30 days" (a long-lived bypass is the opposite of the safest option), a separate admin role (the app is single-user, #97).
- Protecting the read-only API tokens (#581) with a code: a token is minted by a signed-in user and can only read.

## Anti-goals

A second factor that can be skipped by guessing a cookie, replaying a code, or resetting the password. A lock-out with no recovery. A TOTP secret that a copy of the database alone would reveal.

## Constraints

- Vanilla ES modules and no new runtime dependency where a small, tested module will do: base32, HMAC-SHA-1 (Node `crypto`) and the QR encoder are written in-house and tested against the RFC vectors. Pure logic imports no DOM, network or `ui.js`.
- Secrets and codes follow the password rules in `CLAUDE.md`: never logged, compared in constant time, errors say nothing about which part was wrong.
- A new route is rate-limited; a new session-creating path calls `recordSignIn`; a new route that reveals a credential joins the token-denied list (`TOKEN_DENIED_PATHS`).
- Every string through `t()` in en/es/pl; the login gate keeps its focus and field-error behaviour (7.21.0).
- A new migration is numbered above the newest on `main` at merge time.

## Approaches considered

1. **Pending-login ticket, second endpoint (chosen).** `POST /auth/login` accepts the password and, for an account with a second factor, answers `{ totpRequired: true }` and sets a short-lived `pending` cookie instead of a session. Only `POST /auth/login/totp` accepts it. The pending ticket lives in its own table, so it can never be mistaken for a session by any other route.
2. **A session with a `needs_second_factor` flag.** Rejected: every route that reads a session would have to remember to check the flag, and one missed check is a bypass.
3. **Send password and code together in one request.** Rejected: it tells a client which accounts have a second factor only after a password is known, but it gives a guesser the password and code in one try, and the gate cannot show a separate code step or its errors.

## Decisions (the safest option each time)

- **The TOTP secret is encrypted at rest.** It has to be recoverable to verify codes, so it is stored AES-256-GCM encrypted under a key derived (HKDF) from a server secret, `TOTP_ENCRYPTION_KEY` (32 characters or more), which never reaches the database. A stolen database alone does not reveal it. Like `BANK_IMPORT_KEY`, the key is required to *enrol*, not to start the server: without it Settings > Security says how to enable the feature and sign-in is unchanged. `setup.sh` and `setup.ps1` generate it for new installs. If the key is lost or changed, existing secrets cannot be decrypted, so those accounts fall to the recovery codes or the admin script; the docs say to back it up with the database.
- **Algorithm:** SHA-1, 6 digits, 30-second steps (what every authenticator app supports), accepting the previous and next step for clock drift. The secret is 160 bits from `crypto.randomBytes`.
- **Replay:** the last accepted time step is stored per user, and a code at or before it is refused, so a code seen over a shoulder or in a log cannot be used again, including within its own window. The compare and update are one atomic SQL statement.
- **Recovery codes:** 10, each 10 characters from an alphabet without look-alikes (about 50 bits), shown once, stored argon2-hashed (the project's existing hasher), each usable once. Using one emails the owner and shows how many remain. Regenerating them needs the password and a code and invalidates the old set.
- **The pending ticket:** 5 minutes, one per attempt chain, stored hashed, `httpOnly`, `SameSite=Strict`, cleared after success. **Five wrong codes destroy it** (the password must be entered again), and each wrong code also counts against the existing per-account throttle and the per-address limiter, so a guesser cannot reset the budget by restarting.
- **Enrolling and disabling re-ask for the password.** Enrolment is two steps: the server issues a secret and an `otpauth://` URI, held encrypted as *pending* and not yet in force, and only a correct code from it turns the factor on and returns the recovery codes. Disabling needs the password and a current code or a recovery code. Enabling revokes **every other session**, so a stolen session cannot ride along; the one that enrolled stays.
- **Password reset does not bypass the factor.** The forgot-password link and the `reset-password` script change the password only; the next sign-in still asks for the code. The admin script for a lost phone is separate and explicit: a `reset-totp` script next to `server/scripts/reset-password.js` clears the secret, the recovery codes and any pending tickets for an account, and lifts its throttle. It needs shell access to the server, the same trust as the existing reset script.
- **Mail:** turning the factor on or off, and using a recovery code, send the owner an email (when mail is configured), the same notice style as the new-device email (#683). It never contains a code.
- **New-device notice (#683) and `recordSignIn`** run after the second factor succeeds, never after the password alone.
- **The status endpoint** answers only to a signed-in user; the login endpoints reveal that an account needs a code only after the password is correct, so an attacker without the password learns nothing.
- **Hygiene:** codes are never logged or put in URLs; every comparison is constant-time; a wrong password, an unknown account and a throttled account keep today's identical answers.

## Data model

- `users`: `totp_secret_enc` (text, null when off), `totp_enabled_at` (timestamptz, null when off), `totp_last_step` (bigint).
- `totp_enrolments`: one pending secret per user (`user_id` unique, encrypted secret, `created_at`, a 10-minute expiry); deleted on confirm, cancel or expiry.
- `recovery_codes`: `user_id`, `code_hash` (argon2), `used_at`. Cascade with the user.
- `totp_pending_logins`: `id_hash` (the cookie value is hashed, like sessions), `user_id`, `attempts`, `expires_at`, session metadata for the new-device notice. Pruned by the existing session-pruning job.

## Flows

1. **Enrol:** Settings > Security > Two-factor sign-in > Turn on: password, then QR code and secret, then a code, then the recovery codes (a confirm box: "I have saved these"; copy and download as a text file).
2. **Sign in:** password, then (if on) a second step: a code field (`autocomplete="one-time-code"`, numeric keypad) with a "Use a recovery code" switch and a Back link. Wrong code: the field error pattern from 7.21.0 and focus stays in the field; after the fifth, the gate returns to the password step with an explanation.
3. **Turn off / new recovery codes:** Settings > Security, password plus a code.
4. **Lost phone:** a recovery code at the sign-in step; or the `reset-totp` script.

## Staged rollout (each stage shippable; version, CHANGELOG and What's New as `CLAUDE.md` requires)

1. **Pure cores and storage** (invisible): base32, HOTP/TOTP with the RFC 4226 and 6238 test vectors, the step and drift logic, otpauth URI, recovery-code generation and formatting, AES-GCM envelope with HKDF, the QR encoder. Migration for the tables above. Jest, Stryker scope with floors from a CI report.
2. **Server routes and the script:** enrolment, confirm, status, `login` change and `login/totp`, disable, regenerate, revoke-other-sessions, mail notices, `reset-totp`, limits, token denial, `TOTP_ENCRYPTION_KEY` wiring (compose, `.env.example`, setup scripts, DEPLOYMENT.md, SECURITY.md). The acceptance server tests: enrolment, sign-in with and without a second factor, replay, recovery codes, and every rate limit.
3. **UI:** the sign-in step and the Settings > Security panel, strings in en/es/pl, accessibility, Playwright tests including the lost-phone paths. Closes #682.

## Test plan (highlights)

- RFC vectors for HOTP and TOTP; drift of one step accepted and two refused; a code replayed in the same step refused; the same code in the next step after a different one accepted only if later.
- Enrol: a wrong confirm code leaves the factor off; an expired enrolment is refused; a second enrolment replaces the pending one; confirm returns ten codes once and never again.
- Sign-in: no factor behaves as today; with a factor, no session cookie is set until the code passes; the pending cookie cannot call any `/api` route; five wrong codes destroy the ticket; an expired ticket is refused; a ticket cannot be used for another account.
- Recovery: each code works once; a used code is refused; regenerating invalidates the old set.
- Rate limits: the per-address limiter, the per-account throttle and the per-ticket cap each refuse independently.
- Safety: the secret is not readable from the database (ciphertext only); a wrong key fails closed; reset-password and the forgot-password flow still require the code afterwards; the new-device mail waits for the second factor; `reset-totp` returns the account to password-only and clears its throttle.
- Accessibility: the new gate step and the Settings panel through the existing focus, field-error and contrast guards.

## Left to the builder

Table and column names, copy, the QR size and error-correction level, the recovery-code file name, and how the Settings panel is laid out.
