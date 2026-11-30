export const shorthands = undefined;

export async function up(pgm) {
    // A 401(k) loan is a debt (debt_type = 'retirementLoan') borrowed from a
    // 401(k) account and repaid from an income. The account link is NO ACTION (the
    // delete is refused, like RESTRICT, but checked at the end of the statement): an
    // account that a loan is borrowed from cannot be deleted until the loan is.
    // Deleting the income only clears the link (the loan then needs a new one).
    pgm.sql(`
        ALTER TABLE debts ADD COLUMN IF NOT EXISTS retirement_account_id INTEGER REFERENCES accounts(id) ON DELETE NO ACTION;
        ALTER TABLE debts ADD COLUMN IF NOT EXISTS income_id INTEGER REFERENCES incomes(id) ON DELETE SET NULL;
        ALTER TABLE debts ADD COLUMN IF NOT EXISTS loan_payments INTEGER;
        ALTER TABLE debts ADD COLUMN IF NOT EXISTS paycheck_payment NUMERIC(12,2);
        ALTER TABLE debts ADD COLUMN IF NOT EXISTS paid_off_on DATE;
        CREATE INDEX IF NOT EXISTS idx_debts_retirement_account_id ON debts(retirement_account_id);
        CREATE INDEX IF NOT EXISTS idx_debts_income_id ON debts(income_id);
    `);
}

// MIGRATION SAFETY NOTE: down() drops the five loan columns, which permanently
// discards every 401(k) loan's account link, income link, term, installment and
// payoff date (paid_off_on, the day its balance reached 0).
// The debts themselves stay (a row with debt_type 'retirementLoan' is then read
// as a plain credit card by the older sanitizer), so a rollback keeps balances
// but loses the loan schedule. Nothing else references these columns.
export async function down(pgm) {
    pgm.sql(`
        DROP INDEX IF EXISTS idx_debts_income_id;
        DROP INDEX IF EXISTS idx_debts_retirement_account_id;
        ALTER TABLE debts DROP COLUMN IF EXISTS paid_off_on;
        ALTER TABLE debts DROP COLUMN IF EXISTS paycheck_payment;
        ALTER TABLE debts DROP COLUMN IF EXISTS loan_payments;
        ALTER TABLE debts DROP COLUMN IF EXISTS income_id;
        ALTER TABLE debts DROP COLUMN IF EXISTS retirement_account_id;
    `);
}
