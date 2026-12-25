# Plan by age (#971) — Implementation Plan

> Executed inline (owner asleep, asked for decisions to be made and recorded). Spec: `docs/superpowers/specs/2026-12-25-plan-by-age-design.md`.

**Goal:** an optional birth month on a person, and ages on Retirement (enter the target or a stream's start as an age; ages shown beside dates).

## Global constraints

- Birth month only: `'YYYY-MM'`, year >= 1900, not after the current month; anything else is null.
- Dates stay the stored values; ages are computed for display and input only.
- Personal data: server only (never browser storage), in backups, remapped with the person.
- Migration number 082 (main's newest is 081); `IF NOT EXISTS`; a CHECK on the shape, NULL allowed.
- en/es/pl strings (real translations); keys only lazy pages use go where `tests/unit/enPagesStrings.test.js` says.
- What's New entry under 8.48.0. No version bump.

## Tasks

1. **`src/birthMonth.js`** (pure, server-safe): `sanitizeBirthMonth(value, todayISO)`, `ageOnDate(birthMonth, iso)`, `dateAtAge(birthMonth, age)`, `formatAge(...)` is UI (not here). Jest `tests/unit/birthMonth.test.js` first; scope it in `MUTATE_SCOPE` with a provisional floor (set from CI).
2. **Persistence**: `sanitizePerson` gains `birthMonth`; migration `1755600000082_add-person-birth-month.js`; `routes/persons.js` column. Tests: sanitizer unit tests, `server/test/persons*.test.js` (round trip, a bad value stored as null, CHECK holds), `fieldParity` stays green.
3. **Setting `retirementAgePersonId`**: `settingsSchema.js` (accepted by `isAllowedSetting`, not in the settings-only export), `settingsRemap.js` `remapPersonSettings` (through the person id map; a missing person drops it with a warning), wired in both `importCore.js` paths; the settings-only import skips it like `surplusAccountId`. Unit tests for remap, import and the export skip.
4. **People UI**: month field on the add form and the edit row (`markFieldInvalid` on a bad or future value); the card shows the age. Playwright.
5. **Retirement UI**: target "or at age [N] for [person]" (picker only with two or more people with a birth month; remembered in the setting); each stream option "or at age [N]" when its person has a birth month; ages beside the target and stream dates. Playwright.
6. **Docs and release notes**: What's New 8.48.0, `features.md` entry, new Playwright file in a CI shard.
