// Archiving an income ends it on the date of its last paycheck (the income's
// `endDate`), so past paychecks stay in the history and future ones stop. This
// picks the default for that date: the most recent payday on or before today.

import { getIncomePaydaysInMonth, dateToISO } from './utils.js';

const LOOKBACK_MONTHS = 14;

// YYYY-MM-DD of the latest payday on or before `todayIso`, or `todayIso` itself
// when the income has not paid yet. Paydays come from getIncomePaydaysInMonth, the
// one payday generator, so a first pay date and an end date are respected.
export function lastPayDateOnOrBefore(income, todayIso) {
    const [year, month] = todayIso.split('-').map(Number);
    for (let back = 0; back < LOOKBACK_MONTHS; back++) {
        const d = new Date(year, month - 1 - back, 1);
        const isos = getIncomePaydaysInMonth(income, d.getFullYear(), d.getMonth())
            .map(p => dateToISO(p))
            .filter(iso => iso <= todayIso);
        if (isos.length) return isos.sort()[isos.length - 1];
    }
    return todayIso;
}
