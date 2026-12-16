export const shorthands = undefined;

// Month-end due dates (#876). A debt due on the 29th to 31st, with no weekend
// rule, used to slip into the next month when its month was shorter: due day 31
// put April's payment on May 1. It is now due on the month's last day, so what
// was saved against the slipped date moves with it: edited amounts, legacy
// Cleared keys and posted rows. Keep in step with moveSlippedDebtDates
// (src/ledgerKeyRemap.js), which does the same for an older backup.
//
// An entry already on the target date is kept and the other one stays where it
// is, so nothing is deleted. Posted dates never change: a Cleared key without one
// was posted on its due date, so that date is written down.

// Debts whose dates could slip.
const DEBT = `d.due_date BETWEEN 29 AND 31 AND d.weekend_rule = 'none' AND d.debt_type <> 'retirementLoan'`;

// Keys are free text, and SQL may evaluate conditions in any order, so the parts
// are read behind a CASE: a key of another shape gives NULL, never an error.
const KEY_SHAPE = `'^debt\\|[0-9]{1,18}\\|[^|]+\\|[12][0-9]{3}-(0[1-9]|1[0-2])-[0-9]{2}$'`;
const MONTH_START = `(left(split_part(e.key, '|', 4), 7) || '-01')::date`;

// One month of a debt: `clamped` is its last day, `slipped` the old due date.
const SLIPPED = `LATERAL (SELECT m.clamped + (d.due_date - extract(day FROM m.clamped)::int) AS slipped) s`;

// Moves every saved entry dated `from` to `to` (the two names above). An entry
// can belong to its own month or the one before, so both are tried.
const pairs = (from, to) => ({
    posted: `
        UPDATE posted_transactions p
        SET occurrence_date = x.${to}, row_version = p.row_version + 1
        FROM (
            SELECT q.id, m.clamped, s.slipped
            FROM posted_transactions q
            JOIN debts d ON d.id = q.source_id AND d.user_id = q.user_id AND ${DEBT}
            CROSS JOIN LATERAL (VALUES
                (q.occurrence_date - extract(day FROM q.occurrence_date)::int),
                ((q.occurrence_date - extract(day FROM q.occurrence_date)::int + 1 + interval '1 month')::date - 1)
            ) AS m(clamped)
            CROSS JOIN ${SLIPPED}
            WHERE q.source_type = 'debt'
        ) x
        WHERE p.id = x.id AND x.slipped > x.clamped AND p.occurrence_date = x.${from}
          AND NOT EXISTS (
              SELECT 1 FROM posted_transactions o
              WHERE o.user_id = p.user_id AND o.source_type = p.source_type AND o.source_id = p.source_id
                AND o.account_id = p.account_id AND o.occurrence_date = x.${to}
          );`,
    keyed: (table, column, set) => `
        UPDATE ${table} t
        SET ${column} = x.new_key, ${set}
        FROM (
            SELECT k.user_id, k.key, m.clamped, s.slipped,
                   split_part(k.key, '|', 4) AS day_text,
                   'debt|' || split_part(k.key, '|', 2) || '|' || split_part(k.key, '|', 3) || '|'
                       || to_char(${to}, 'YYYY-MM-DD') AS new_key
            FROM (
                SELECT e.user_id, e.key,
                       CASE WHEN e.key ~ ${KEY_SHAPE} THEN split_part(e.key, '|', 2)::bigint END AS debt_id,
                       CASE WHEN e.key ~ ${KEY_SHAPE} THEN ${MONTH_START} END AS month_start
                FROM (SELECT user_id, ${column} AS key FROM ${table}) e
            ) k
            JOIN debts d ON d.id = k.debt_id AND d.user_id = k.user_id AND ${DEBT}
            CROSS JOIN LATERAL (VALUES (k.month_start - 1), ((k.month_start + interval '1 month')::date - 1)) AS m(clamped)
            CROSS JOIN ${SLIPPED}
        ) x
        WHERE t.user_id = x.user_id AND t.${column} = x.key
          AND x.slipped > x.clamped AND x.day_text = to_char(x.${from}, 'YYYY-MM-DD')
          AND NOT EXISTS (SELECT 1 FROM ${table} o WHERE o.user_id = t.user_id AND o.${column} = x.new_key);`,
});

function move(pgm, from, to) {
    const sql = pairs(from, to);
    pgm.sql(sql.posted);
    pgm.sql(sql.keyed('ledger_amount_overrides', 'override_key', `date = CASE WHEN t.date IS NULL THEN NULL ELSE x.${to} END`));
    // A posted date equal to the due date is stored as NULL.
    pgm.sql(sql.keyed('ledger_cleared_transactions', 'cleared_key', `posted_date = NULLIF(COALESCE(t.posted_date, x.${from}), x.${to})`));
}

export async function up(pgm) {
    move(pgm, 'slipped', 'clamped');
}

// MIGRATION SAFETY NOTE: down() moves the same debts' month-end entries back to
// the slipped dates, where the earlier version looks for them, including ones
// made after the upgrade. It deletes nothing and keeps posted dates. An entry
// whose slipped date is already taken stays on the month's last day, where the
// earlier version ignores an edited amount or Cleared mark.
export async function down(pgm) {
    move(pgm, 'clamped', 'slipped');
}
