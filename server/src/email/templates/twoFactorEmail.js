import { escapeHtml } from '../../sanitizers/index.js';

// #682: a change to the account's second factor, or a recovery code used to
// sign in. Never contains a code or a secret: it only tells the owner it
// happened, so a change they did not make is noticed.
const MESSAGES = {
    enabled: {
        subject: 'Two-factor sign-in turned on for MyFinances',
        line: 'Two-factor sign-in was just turned on for your MyFinances account. Every other signed-in device was signed out.',
        advice: 'If this was you, there is nothing to do. If not, change your password at once and sign in again.'
    },
    disabled: {
        subject: 'Two-factor sign-in turned off for MyFinances',
        line: 'Two-factor sign-in was just turned off for your MyFinances account.',
        advice: 'If this was you, there is nothing to do. If not, sign in, change your password and turn it back on in Settings > Security.'
    },
    recovery: {
        subject: 'A recovery code was used to sign in to MyFinances',
        line: 'A recovery code was just used to sign in to your MyFinances account.',
        advice: 'If this was you, there is nothing to do: that code cannot be used again. If not, sign in, change your password and create new recovery codes in Settings > Security.'
    },
    regenerated: {
        subject: 'New recovery codes created for MyFinances',
        line: 'New recovery codes were just created for your MyFinances account. The old ones no longer work.',
        advice: 'If this was you, there is nothing to do. If not, change your password at once.'
    }
};

export default function twoFactorEmail({ kind, when } = {}) {
    const m = MESSAGES[kind] || MESSAGES.disabled;
    const at = when ? ` (${when})` : '';
    return {
        subject: m.subject,
        html: `<p>${escapeHtml(m.line)}${escapeHtml(at)}</p><p>${escapeHtml(m.advice)}</p>`,
        text: `${m.line}${at}\n\n${m.advice}`
    };
}

export const TWO_FACTOR_EMAIL_KINDS = Object.keys(MESSAGES);
