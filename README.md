# MyFinances

[![CI](https://github.com/jasonkryst/MyFinances/actions/workflows/ci.yml/badge.svg)](https://github.com/jasonkryst/MyFinances/actions/workflows/ci.yml)
[![CodeQL](https://github.com/jasonkryst/MyFinances/actions/workflows/codeql.yml/badge.svg)](https://github.com/jasonkryst/MyFinances/actions/workflows/codeql.yml)
[![Copilot](https://github.com/jasonkryst/MyFinances/actions/workflows/agents/copilot-pull-request-reviewer/badge.svg)](https://github.com/jasonkryst/MyFinances/actions/workflows/agents/copilot-pull-request-reviewer)
[![Release](https://github.com/jasonkryst/MyFinances/actions/workflows/release-please.yml/badge.svg)](https://github.com/jasonkryst/MyFinances/actions/workflows/release-please.yml)

_A modern, privacy-first web app to track accounts, debts, income, and spending, helping you plan and visualize your path to financial freedom._

Self-hosted: your data lives in your own PostgreSQL server. MyFinances runs as a small Docker stack (nginx + Node.js API + PostgreSQL) that you deploy yourself (see [DEPLOYMENT.md](DEPLOYMENT.md)); the calculations run in your browser, and your data syncs across every device you sign in from. Since 7.0.0 the server is required: browser-only storage was removed.

**Security Status**: ✅ Production-Ready | **Risk Level**: LOW | **Audit Date**: November 27, 2026 (v8.8.6, [report](docs/audit/security/SECURITY_AUDIT_2026-11-27.md)) | **Last Scan**: 0 HIGH, 0 MEDIUM; CodeQL 0 open alerts

---

## 🚀 Quick Start

```bash
# Run the stack (nginx + API + PostgreSQL); first time: ./setup.sh or .\setup.ps1
docker compose up -d        # Pull the release images and run at http://localhost:32900
docker compose down         # Stop

# Frontend development: bind-mount the working tree so edits need only a refresh
docker compose -f docker-compose.yml -f docker-compose.build.yml -f docker-compose.dev.yml up -d --build

# Open browser and sign in (or create the account on first run)
http://localhost:32900

# Run tests (needs the running stack; set TEST_EMAIL/TEST_PASSWORD for its user;
# tests WIPE the server's data, so never point them at real data)
pytest tests/ -v                  # Run all tests
pytest tests/security/ -v         # Security tests only
pytest tests/features/ -v         # Feature tests only
pytest tests/ui/ -v               # UI/UX tests only
pytest tests/integration/ -v      # End-to-end tests only
pytest -m "not slow" -v           # Skip slow tests
```

For production (secrets, reverse proxy, HTTPS, backups) see [DEPLOYMENT.md](DEPLOYMENT.md). For test setup and the CI layout see [tests/README.md](tests/README.md) and [docs/architecture/testing.md](docs/architecture/testing.md).

---

## 🔒 Security & Privacy

- ✅ **Self-hosted data** — your data goes only to the server you deploy; nothing is sent to third parties, and no financial data is kept in browser storage (only device preferences such as theme and language)
- ✅ **Authenticated server** — argon2id password hashing, server-side sessions in httpOnly/Secure/SameSite cookies, CSRF tokens on every write, a NIST-style new-password policy, a list of active sessions you can sign out, and read-only API tokens
- ✅ **Strict CSP and sanitization** — no inline scripts or styles, every user-supplied value is escaped, every import is size-limited, validated and re-sanitized
- ✅ **Continuous scanning** — CodeQL, Trivy (image, filesystem and IaC) and Dependency Review run on every push and pull request; findings feed the [GitHub Security tab](https://github.com/jasonkryst/MyFinances/security)
- ✅ **No tracking by default** — self-hosters can opt their own instance into Google Analytics with an environment variable (see [DEPLOYMENT.md](DEPLOYMENT.md)); nothing is sent unless you configure it

Details: [SECURITY.md](SECURITY.md) (practices, CSP policy, vulnerability reporting), [docs/architecture/overview.md](docs/architecture/overview.md) (security implementation) and the [audit reports](docs/audit/security/).

---

## 📋 What it does

The complete list, by area, is in **[docs/features.md](docs/features.md)**. In short:

- **Financial Health dashboard** — debt-to-income, emergency-fund coverage, savings rate, credit utilization, net worth and a plain-language health summary
- **Accounts, Income and People** — checking, savings, investment and retirement accounts with balance history; effective-dated income and bonuses; shared accounts and debts split across family members
- **Debts and payoff planning** — Avalanche, Snowball and priority strategies, promotional APRs, 401(k) loans, a payoff calendar, what-if sliders, a target-date back-calculator, and a plan you can commit to so your future months use its payments
- **Recurring items, Budget and Savings** — recurring bills, income and transfers with weekend rules, expense budgets, emergency and sinking funds
- **Ledger and Reconciliation** — a running-balance ledger of every past and projected transaction with overrides, Cleared marks, posted dates, auto-posting and manual or split transactions; reconcile an account to a statement
- **Reports, Forecast and Retirement** — cash flow, spending and net-worth reports, a calendar, a surplus analysis and a retirement planner with Coast FIRE
- **Notifications** — in-app and email alerts for due dates, low balances, promotional APR endings and more
- **Data management** — JSON backup, import and merge, CSV export, change history with undo, and an installable offline-capable PWA
- **Accessibility and languages** — keyboard-first navigation, a command palette, light, dark and high-contrast themes, screen-reader support, and English, Spanish and Polish

New to the app? Start with the [user guide](docs/user-guide.md), or click **❓ Help** in the toolbar for the in-app guide.

---

## 📚 Documentation

- **[CHANGELOG.md](CHANGELOG.md)** — version history and release notes
- **[ROADMAP.md](ROADMAP.md)** — current roadmap (Now / Next / Later) and recent releases; the earlier v4-era roadmap is in [docs/history/ROADMAP-v4.md](docs/history/ROADMAP-v4.md)
- **[docs/features.md](docs/features.md)** — the full feature list
- **[docs/user-guide.md](docs/user-guide.md)** — a walkthrough of the main pages and the payoff strategies
- **[docs/integrations.md](docs/integrations.md)** — show your figures in Home Assistant, Homepage or Glance with a read-only token
- **[SECURITY.md](SECURITY.md)** — security practices, CSP policy, vulnerability reporting
- **[DEPLOYMENT.md](DEPLOYMENT.md)** — production deployment (Nginx, Apache, Docker)
- **[CONTRIBUTING.md](CONTRIBUTING.md)**, **[AGENTS.md](AGENTS.md)** and **[CLAUDE.md](CLAUDE.md)** — how to contribute, operational notes for automated agents, and the project rulebook (commands, architecture, conventions)
- **[docs/architecture/](docs/architecture/)** — [overview](docs/architecture/overview.md) (file structure, technologies, formulas, security implementation), [features](docs/architecture/features.md), [storage](docs/architecture/storage.md) and [testing](docs/architecture/testing.md)
- **[tests/README.md](tests/README.md)** — test documentation
- **[docs/audit/](docs/audit/)** — security, accessibility, test and other audit reports
- **[guide.html](guide.html)** — the in-app user guide

---

## 📱 Browser Support & Requirements

| Browser | Version | Support |
|---------|---------|---------|
| Chrome | 60+ | ✅ Full |
| Firefox | 55+ | ✅ Full |
| Safari | 12+ | ✅ Full |
| Edge | 79+ | ✅ Full |
| IE 11 | — | ❌ Not supported |

**Required**: ES6+ JavaScript, cookies enabled (for sign-in), CSS Grid & Flexbox, CSS custom properties, and a reachable MyFinances server.

---

## 🚀 Deployment

```bash
docker compose up -d        # nginx + API + PostgreSQL at http://localhost:32900
```

See [DEPLOYMENT.md](DEPLOYMENT.md) for the Docker stack, secrets, reverse proxy, HTTPS and backups.

---

## 🐛 Troubleshooting

**My data disappeared.**
> Your data lives in the server's PostgreSQL volume. Check that you signed in to the right server, and that the volume wasn't removed (`docker compose down -v` deletes it). Use **Backup & Restore → Export** regularly as a portable JSON backup you can re-import any time.

**Import says "duplicate skipped" but I wanted to update.**
> Delete or rename the existing item first, then re-import. Or use inline editing to update manually.

**The payoff date is very far away.**
> Increase your monthly payment, switch to Avalanche strategy, or use the What-If slider to see required payment increase.

**Payment is less than minimum required.**
> The app will show an error. Your total monthly budget must cover what every debt in the plan needs: its minimum payment, or its fixed amount if you chose one.

**A debt shows a ⚠️ neg-amort badge.**
> Your minimum payment is too low to cover monthly interest. Increase the payment or reduce the APR (e.g. balance transfer).

**Mobile menu isn't working.**
> Check that JavaScript is enabled and no CSP violations appear in the browser console.

**Data isn't persisting between refreshes.**
> If the "Couldn't save your last change" banner appeared, the server rejected or never received the change. Check the server logs (`docker compose logs server`) and your connection, then reload to see what's saved.

**"Can't reach your server" appears.**
> The app could not reach the API. Check that the stack is running (`docker compose ps`), then press **Try again**.

---

## 📞 Support & Contributions

- **Questions and ideas:** [Discussions](https://github.com/jasonkryst/MyFinances/discussions)
- **Bugs, feature requests and accessibility barriers:** [open an issue](https://github.com/jasonkryst/MyFinances/issues/new/choose) using one of the forms
- **Security vulnerabilities:** report them [privately](https://github.com/jasonkryst/MyFinances/security/advisories/new), never in a public issue; see [SECURITY.md](SECURITY.md#vulnerability-reporting)
- **Contributing code, tests or translations:** see [CONTRIBUTING.md](CONTRIBUTING.md) and [ROADMAP.md](ROADMAP.md)
- **Accessibility commitment and known limitations:** [ACCESSIBILITY.md](ACCESSIBILITY.md)
- Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md)

---

**Start your journey to being debt-free today!** 💰

---

*See [CHANGELOG.md](CHANGELOG.md) for the current version and release history.*
