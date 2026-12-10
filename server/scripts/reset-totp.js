// Turn off two-factor sign-in for an account from the server host (#682): the
// way back when the phone and the recovery codes are both lost.
//
//   docker compose run --rm server node scripts/reset-totp.js
//
// Prompts for the account email (it can be piped on stdin). It clears the
// account's second-factor secret, its recovery codes, any unconfirmed enrolment
// and any half-finished sign-in, signs out every session, and lifts a failed
// sign-in throttle, so the next sign-in needs only the password. It does not
// change the password; use reset-password.js for that. Having shell access to
// the server is the same trust as the other scripts here.

import readline from 'node:readline';
import { stdin, stdout } from 'node:process';
import { pool } from '../src/db.js';
import { normalizeEmail, EMAIL_MATCH_SQL } from '../src/auth/email.js';
import { throttleKey } from '../src/auth/loginThrottle.js';
import { clearTotp } from '../src/auth/totpStore.js';

async function promptLine(prompt) {
    stdout.write(prompt);
    const rl = readline.createInterface({ input: stdin });
    let line = '';
    for await (const l of rl) { line = l; break; }
    rl.close();
    return line;
}

async function main() {
    const email = normalizeEmail(await promptLine('Account email: '));
    stdout.write('\n');

    const { rows } = await pool.query(`SELECT id, email, totp_enabled_at FROM users WHERE ${EMAIL_MATCH_SQL} ORDER BY id LIMIT 1`, [email]);
    if (rows.length === 0) {
        const { rows: all } = await pool.query('SELECT count(*)::int AS n FROM users');
        console.error(all[0].n === 0
            ? 'No account exists yet. Create one with: node scripts/create-user.js'
            : `No account with the email ${JSON.stringify(email)}. Check the address (it is not case-sensitive).`);
        process.exitCode = 1;
        return;
    }
    const user = rows[0];
    const wasOn = user.totp_enabled_at !== null;

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        await clearTotp(user.id, client);
        const { rowCount: sessions } = await client.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
        await client.query('DELETE FROM login_throttle WHERE email_key = $1', [throttleKey(user.email)]);
        await client.query('COMMIT');
        console.log(wasOn
            ? `Two-factor sign-in is now off for ${user.email}. ${sessions} signed-in session(s) were signed out.`
            : `${user.email} had two-factor sign-in off already. Any unconfirmed setup was cleared and ${sessions} session(s) were signed out.`);
        console.log('The next sign-in needs only the password. Turn it back on in Settings > Security.');
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

main()
    .catch(err => {
        console.error(err);
        process.exitCode = 1;
    })
    .finally(() => pool.end());
