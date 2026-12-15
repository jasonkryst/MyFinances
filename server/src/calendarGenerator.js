// Server-side ICS generator for the public calendar.ics endpoint. It loads the
// user's state with loadUserState (the same app-shaped object the background
// jobs use, built from each route's own listForUser, so it matches what the
// browser holds); the ICS text, the event selection, the titles and the #864
// detailed descriptions come from the pure src/calendarCore.js, the same module
// the browser's download uses (#526), imported by relative path (the Docker
// image copies src/ to /src, like the sanitizers).

import { buildIcs } from '../../src/calendarCore.js';
import { SHOW_ARCHIVED_DEBTS, CALENDAR_DETAILED_DESCRIPTIONS } from '../../src/settingsSchema.js';
import { loadUserState } from './jobs/loadUserState.js';

function settingValue(state, key) {
    return (state.settings || []).find(s => s.key === key)?.value;
}

export async function generateIcsFromDbRows(userId, baseUrl, now = new Date()) {
    const state = await loadUserState(userId);
    return buildIcs({
        accounts: state.accounts,
        bills: state.bills,
        debts: state.debts,
        recurringTemplates: state.recurringTemplates,
        incomes: state.incomes,
        expenses: state.expenses,
        // Mirrors the frontend's "Show archived debts" setting (settings.value is
        // jsonb, so pg hands back an already-parsed boolean).
        showArchived: settingValue(state, SHOW_ARCHIVED_DEBTS) === true,
        // #864: on unless the user turned it off.
        detailed: settingValue(state, CALENDAR_DETAILED_DESCRIPTIONS) !== false,
        state,
        appUrl: baseUrl,
        now,
    });
}
