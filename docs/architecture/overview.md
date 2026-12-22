# Architecture overview

Where things live, the technologies used, the calculation formulas and the security implementation. The README links here; the module map and per-feature internals are in [features.md](features.md), [storage.md](storage.md) and [testing.md](testing.md), and the project rules are in [CLAUDE.md](../../CLAUDE.md).

### File Structure

The frontend has no build step, so the repository root holds the app itself.

```
index.html, guide.html      — App shell (with the CSP meta tag) and the in-app usage guide
styles.css (first page), styles-pages.css (other pages, loaded after it), styles-csp-classes.css, guide.css — Stylesheets (no inline styles, for the CSP)
manifest.json, sw.js, icons/ — PWA manifest, service worker and generated icon set
env-config.js               — Placeholder for the optional analytics setting (the Docker image generates the real one)
src/                        — Frontend ES modules, one per feature, plus src/locales/ (en, es, pl)
server/                     — Node.js + Express API over PostgreSQL: routes, auth, migrations,
                              background jobs, email templates, scripts and its own tests (server/test/)
tests/                      — pytest + Playwright suites (features, ui, security, a11y, integration,
                              postgres), Jest unit tests (tests/unit/) and the shared harness
tools/                      — Dev tooling: Stryker scope and per-file floors, Lighthouse sign-in, icon generator
docs/                       — architecture/ (module map and internals), audit/ (security, a11y, test reports),
                              history/ (archived roadmap), superpowers/ (design specs), examples/, implementation/
docker-compose.yml, docker-compose.dev.yml, docker-compose.mailpit.yml, Dockerfile, nginx.conf,
docker-entrypoint.d/        — The Docker stack: nginx + server + PostgreSQL, a dev override that
                              bind-mounts the frontend, and a Mailpit override for email testing
setup.sh, setup.ps1, backup.*, restore.* — Secrets setup, backup and restore scripts
```

For the module map (which file owns what), see [CLAUDE.md](../../CLAUDE.md) and the other files in this folder.

> **Known gap:** The standalone Bills UI (`#billForm`/`#billList`) was removed in favor of Recurring Templates, but `bills.js` still defines the full bills data model and calculation logic — `app.bills` is read by `accounts.js`, `health.js`, `ledger.js`, and `strategy.js`, and round-trips through import/export. There is currently no reachable UI to add or edit a bill.

### Key Technologies

- **Frontend**: Vanilla ES6+ JavaScript — no frameworks, no build step (the published image minifies each file, `tools/minify`)
- **Storage**: Self-hosted PostgreSQL via a Node.js + Express API (required)
- **Charts**: Chart.js 4.4.3 via CDN, loaded with the first chart
- **Testing**: pytest + Playwright (browser automation)

### Formulas & Algorithms

#### Interest Calculation (Daily Compounding)
```
monthlyInterest = balance × ((1 + APR / 100 / 365)^daysInMonth − 1)
```

#### Interest Paid to Date
```
totalAccrued = originalBalance × ((1 + APR/100/365)^daysSinceOpened − 1)
interestPaid = max(0, totalAccrued − principalPaidDown)
```

#### Target Payoff Date Back-Calculator (Binary Search)
```
lo  = sum of all minimum payments
hi  = 2 × totalBalance + 10,000
for 60 iterations:
    mid = (lo + hi) / 2
    if calculatePaymentPlan(mid) pays off by target date → hi = mid
    else → lo = mid
```

### Security Implementation

#### Input Validation & Sanitization
- `normalizeText()` — strips dangerous characters from text fields
- `sanitizeFiniteNumber()` — validates numbers with optional min/max bounds
- `sanitizeInteger()` — integer validation
- `sanitizeDateISO()` — strict YYYY-MM-DD format validation
- `escapeHtml()` — HTML entity encoding for all output via `innerHTML`

#### Import Safety
- Maximum file size: 2 MB
- JSON validation with try-catch — a malformed file surfaces the native parse error (position/line/column when the browser provides it) inline in the Import tab's error banner, never a popup alert
- Complete re-sanitization on every import (all `sanitize*` functions run again)
- Per-field coercion/rejection warnings — a collapsible "Import succeeded — N issues found" list names every field that was coerced to a default and every record dropped for missing/invalid required fields, across all importable collections
- Duplicate detection and filtering
- Type checking on all fields

#### Content Security Policy (CSP)
```
default-src 'self';
script-src 'self' https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js;
style-src 'self';
img-src 'self' data:;
font-src 'self';
connect-src 'self' https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js;
object-src 'none';
base-uri 'self';
form-action 'self'
```

> `frame-ancestors 'none'` is enforced via `X-Frame-Options: DENY` HTTP header (browsers ignore `frame-ancestors` in `<meta>` CSP tags per spec). Server deployments in [DEPLOYMENT.md](../../DEPLOYMENT.md) add it via the HTTP CSP header.

