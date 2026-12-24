// #928: today's dollars. Long-range figures (the Retirement projection, Coast
// FIRE, the Net Worth projection) can be shown in what the money will buy
// today instead of its face value then. Pure: no DOM, no state; the plan
// setting is `inflationRatePct` (settingsSchema.js), the view choice a device
// preference (dollarsView.js).

export const INFLATION_RATE_DEFAULT = 2.5;
export const INFLATION_RATE_MAX = 15;

const num = v => (typeof v === 'number' ? v : Number(v));

/** The plan setting, kept to 0..15 (hundredths); anything else is the default. */
export function sanitizeInflationRate(value) {
    if (value === null || value === undefined || value === '') return INFLATION_RATE_DEFAULT;
    const n = num(value);
    if (!Number.isFinite(n) || n < 0 || n > INFLATION_RATE_MAX) return INFLATION_RATE_DEFAULT;
    return Math.round(n * 100) / 100;
}

/** The real rate of return, in percent (Fisher: (1 + n) / (1 + i) - 1). */
export function realRate(nominalPct, inflationPct) {
    const n = Number.isFinite(num(nominalPct)) ? num(nominalPct) : 0;
    const i = Number.isFinite(num(inflationPct)) ? num(inflationPct) : 0;
    if (i === 0) return n;
    return ((1 + n / 100) / (1 + i / 100) - 1) * 100;
}

/** How much prices rise over `months` at `inflationPct` a year (1 for none). */
export function inflationFactor(months, inflationPct) {
    const m = num(months);
    const i = num(inflationPct);
    if (!Number.isFinite(m) || m <= 0 || !Number.isFinite(i) || i === 0) return 1;
    return Math.pow(1 + i / 100, m / 12);
}

/** `amount` dollars `months` from now, in today's dollars. */
export function toRealDollars(amount, months, inflationPct) {
    const a = num(amount);
    if (!Number.isFinite(a)) return 0;
    return a / inflationFactor(months, inflationPct);
}

/** Today's dollars as the face value `months` from now. */
export function toNominalDollars(amount, months, inflationPct) {
    const a = num(amount);
    if (!Number.isFinite(a)) return 0;
    return a * inflationFactor(months, inflationPct);
}
