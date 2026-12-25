// A person's birth month (#971): 'YYYY-MM', never a full date (the owner's
// choice: less personal data, and ages to the month are enough for planning).
// Retirement turns ages into dates and shows the age beside a date; the date is
// always what is stored.
//
// Pure: no DOM, no network. The server imports it through sanitizers.js.

export const MIN_BIRTH_YEAR = 1900;
export const MAX_AGE = 120;

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])(?:-(\d{2}))?$/;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIso(iso) {
    const m = typeof iso === 'string' ? ISO_RE.exec(iso) : null;
    if (!m) return null;
    const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return { y, mo };
}

function parseMonth(value) {
    const m = typeof value === 'string' ? /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value) : null;
    return m ? { y: Number(m[1]), mo: Number(m[2]) } : null;
}

/**
 * 'YYYY-MM' or null. A full date keeps only its month. The year is from
 * MIN_BIRTH_YEAR, and the month not after today's (when today is given).
 */
export function sanitizeBirthMonth(value, todayISO) {
    if (typeof value !== 'string') return null;
    const m = MONTH_RE.exec(value.trim());
    if (!m) return null;
    const y = Number(m[1]); const mo = Number(m[2]);
    if (m[3] !== undefined) {
        const d = Number(m[3]);
        const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
        if (d < 1 || d > last) return null;
    }
    if (y < MIN_BIRTH_YEAR) return null;
    const today = parseIso(todayISO);
    if (today && (y > today.y || (y === today.y && mo > today.mo))) return null;
    return `${m[1]}-${m[2]}`;
}

/** Whole years on that date; the birth month counts as the birthday. Null before birth. */
export function ageOnDate(birthMonth, iso) {
    const born = parseMonth(birthMonth);
    const on = parseIso(iso);
    if (!born || !on) return null;
    const age = on.y - born.y - (on.mo < born.mo ? 1 : 0);
    return age >= 0 ? age : null;
}

/** 'YYYY-MM-01' of the month the person turns `age` (an integer 0 to MAX_AGE), or null. */
export function dateAtAge(birthMonth, age) {
    const born = parseMonth(birthMonth);
    if (!born || !Number.isInteger(age) || age < 0 || age > MAX_AGE) return null;
    return `${String(born.y + age).padStart(4, '0')}-${String(born.mo).padStart(2, '0')}-01`;
}

/**
 * Whose age Retirement shows beside the household's target date: the chosen
 * person when they have a birth month, otherwise the first person who has one
 * (0 or an unknown id means automatic). Null when no one has one.
 */
export function agePerson(persons, chosenId) {
    const withMonth = personsWithBirthMonth(persons);
    return withMonth.find(p => String(p.id) === String(chosenId)) || withMonth[0] || null;
}

/** The people with a well-formed birth month, in their order. */
export function personsWithBirthMonth(persons) {
    return (Array.isArray(persons) ? persons : []).filter(p => p && parseMonth(p.birthMonth));
}
