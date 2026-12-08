export const shorthands = undefined;

// Posted transactions stage 3b (#812): a legacy Cleared row whose key a posted
// row already covers is redundant, because since 8.19.1 the app reads that
// occurrence's Cleared state (and posted date) from the posted row. The key is
// the Ledger's type|source|account|date, rebuilt from the row's own columns.
// Only rows with a source id can be covered (the unique index skips the rest).
// Cleared keys with no posted row (orphans, manual or interest rows, users not
// yet converted) are never touched. Idempotent: a second run finds nothing.
export async function up(pgm) {
    pgm.sql(`
        DELETE FROM ledger_cleared_transactions c
        USING posted_transactions p
        WHERE p.user_id = c.user_id
          AND p.source_id IS NOT NULL
          AND c.cleared_key = p.source_type || '|' || p.source_id || '|' || p.account_id || '|' || to_char(p.occurrence_date, 'YYYY-MM-DD');
    `);
}

// MIGRATION SAFETY NOTE: down() re-creates a legacy Cleared key (with the row's
// cleared_at, and posted_date only when it differs from the occurrence date)
// for EVERY posted row that has a source id, including rows that never had one
// (auto-posted or bank-matched). It loses nothing: a key that already exists is
// kept as it is. Rolling the app back to 8.19.0 also works without this, since
// 8.19.0 reads a posted row as Cleared.
export async function down(pgm) {
    pgm.sql(`
        INSERT INTO ledger_cleared_transactions (user_id, cleared_key, cleared_at, posted_date)
        SELECT p.user_id,
               p.source_type || '|' || p.source_id || '|' || p.account_id || '|' || to_char(p.occurrence_date, 'YYYY-MM-DD'),
               p.cleared_at,
               CASE WHEN p.posted_date <> p.occurrence_date THEN p.posted_date END
        FROM posted_transactions p
        WHERE p.source_id IS NOT NULL
        ON CONFLICT DO NOTHING;
    `);
}
