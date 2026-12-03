// "Go to the record" navigation shared by the Ledger's ↗ buttons and the Reports
// calendar's day popup: switch to the record's page, scroll its card into view
// and flash it. Import-free (it only uses the app object), so it is safe to
// import from any module, including those on the ui.js import cycles.

const RECORD_PAGES = { debt: 'liabilities', income: 'income', recurring: 'recurring' };
const RECORD_CARD_PREFIX = { debt: 'debt-card-', income: 'income-card-', recurring: 'recurring-card-' };

// type is 'debt' | 'income' | 'recurring'; returns false for any other type.
export function navigateToRecordCard(app, type, sourceId) {
    const page = RECORD_PAGES[type];
    if (!page) return false;
    app.switchPage(page);
    setTimeout(() => {
        const el = document.getElementById(`${RECORD_CARD_PREFIX[type]}${sourceId}`);
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('ledger-nav-highlight');
        setTimeout(() => el.classList.remove('ledger-nav-highlight'), 2000);
    }, 150);
    return true;
}
