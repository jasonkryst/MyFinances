# Retirement: plan by age (#971)

## Intent

Retirement planning is easier in ages ("retire at 60, claim Social Security at 67") than in calendar dates. Today Retirement takes only dates: the retirement target and each income stream's start (#929). People has no birth date, so the app cannot turn an age into a date. This adds an optional birth month to a person and lets Retirement take and show ages. Dates stay the stored values, so nothing downstream changes.

## Owner decisions (2026-12-24)

- **A birth month and year only**, never a full date: less personal data, and ages to the month are enough for planning.
- **The retirement target is the household's.** Entered "at age N", it uses a **person picker** (hidden when only one person has a birth month). The date stays the stored value; the age shown beside it is the chosen person's.
- Income streams already carry `personId`: a stream's age is its person's.
- Overnight (2026-12-24): the owner asked for decisions to be made and recorded; the builder's calls below are marked *(call)*.

## Goals

- `persons.birthMonth`: `'YYYY-MM'` or null. Sanitized, persisted (migration, route `columns`), exported, imported (remapped with the person), audited like the name.
- People: an optional "Birth month" field on the add form and the edit row; the card shows the person's age.
- Retirement target: beside the date, "or at age [N] for [person]". Entering an age sets the date; the chosen person is remembered.
- Income-stream options: beside each start date, "or at age [N]" when the stream's person has a birth month.
- Ages beside dates on Retirement: the target ("Jan 2047 · Alex, age 65"), and each stream's start in its list and options table.
- en/es/pl strings, What's New (8.48.0), unit, server and Playwright tests (in a CI shard).

## Non-goals

- No full birth date, no day-level Social Security rules (attaining an age the day before a birthday): ages are counted by month.
- No age anywhere outside Retirement and People (Health, Forecast, Reports stay on dates).
- A date entered as an age does not move when the birth month is edited later: the date is what is stored (the issue's rule).

## Design

- **Pure maths** in a new `src/birthMonth.js` (server-safe, no DOM):
  - `sanitizeBirthMonth(value, todayISO)`: `'YYYY-MM'` with a year from 1900 and a month not after today's; anything else is null. *(call: a future or malformed value is dropped to null rather than refused with a 400, like other optional fields; the forms validate first and say why.)*
  - `ageOnDate(birthMonth, isoDate)`: whole years at that date's month (the birth month counts as the birthday).
  - `dateAtAge(birthMonth, age)`: `'YYYY-MM-01'` of the month the person turns `age`. *(call: the 1st of the birthday month; ages 0 to 120.)*
- **Sanitizer**: `sanitizePerson` gains `birthMonth`. Migration 082 adds `persons.birth_month text` with a CHECK on the `YYYY-MM` shape (NULL allowed); `routes/persons.js` gains the column.
- **Setting** `retirementAgePersonId` (integer, 0 = automatic: the first person with a birth month). It joins `SETTINGS_EXPORT_SCHEMA`; it is remapped through the person id map on import and dropped when the person is not in the backup (falls back to automatic); the settings-only export leaves it out, like the account-id settings. *(call: remembering the choice is what makes "the age shown beside it for the chosen person" stable across reloads.)*
- **People UI**: `<input type="month">` (a text box with a `YYYY-MM` placeholder where the browser has no month picker), validated with `markFieldInvalid`.
- **Retirement UI**: the age controls appear only when at least one person has a birth month; for income-stream options, only when the stream's person has one.

## Left to the builder

Layout and wording within the existing Retirement and People styles; test names.
