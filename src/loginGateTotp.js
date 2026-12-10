// The second step of sign-in (#682). Lazy-loaded (lazyModules.js) only when the
// server says the account has two-factor sign-in on, so every other sign-in
// stays as light as before. The sign-in gate (loginGate.js) owns the markup and
// the password step; this resolves once the code is accepted.
import { t } from './i18n.js';
import { markFieldInvalid, clearFieldInvalid, discardBody } from './utils.js';
import { tooManyAttemptsMessage } from './loginGate.js';

// #682: the second step of sign-in, shown after a correct password when the
// account has two-factor sign-in on. Resolves to true once the server accepts
// the code (the session cookie is set by then) and to false when the person
// goes back to the password step. A wrong code keeps the form, clears the field
// and says how many tries are left; an expired or used-up sign-in returns to
// the password step.
export function completeSecondFactor(els, showMode) {
    const { totpForm, totpCode, totpRecovery, totpCodeGroup, totpRecoveryGroup, totpError, totpSubmit, totpToggle, totpBack,
        totpIntro, subtitleEl, errorEl, passwordInput, submitBtn } = els;
    return new Promise((resolve) => {
        let recoveryMode = false;
        const input = () => (recoveryMode ? totpRecovery : totpCode);
        const setMode = (recovery, { focus = true } = {}) => {
            recoveryMode = recovery;
            totpCodeGroup.classList.toggle('hidden', recovery);
            totpRecoveryGroup.classList.toggle('hidden', !recovery);
            totpIntro.textContent = t(recovery ? 'login.totpRecoveryIntro' : 'login.totpIntro');
            totpToggle.textContent = t(recovery ? 'login.totpUseApp' : 'login.totpUseRecovery');
            totpError.textContent = '';
            for (const field of [totpCode, totpRecovery]) clearFieldInvalid(field, totpError);
            if (focus) input().focus();
        };
        const leave = (result) => {
            totpForm.onsubmit = null;
            totpToggle.onclick = null;
            totpBack.onclick = null;
            totpCode.value = '';
            totpRecovery.value = '';
            resolve(result);
        };
        const backToPassword = (message) => {
            showMode('login');
            subtitleEl.textContent = t('login.subtitleSignIn');
            errorEl.textContent = message || '';
            submitBtn.disabled = false;
            totpSubmit.disabled = false;
            passwordInput.focus();
            leave(false);
        };

        showMode('totp');
        subtitleEl.textContent = t('login.subtitleTotp');
        setMode(false);
        totpSubmit.disabled = false;
        totpBack.onclick = () => backToPassword('');
        totpToggle.onclick = () => setMode(!recoveryMode);
        totpForm.onsubmit = async (event) => {
            event.preventDefault();
            totpError.textContent = '';
            for (const field of [totpCode, totpRecovery]) clearFieldInvalid(field, totpError);
            const field = input();
            const typed = field.value.trim();
            if (!typed) {
                totpError.textContent = t(recoveryMode ? 'login.totpRecoveryRequired' : 'login.totpCodeRequired');
                markFieldInvalid(field, totpError);
                field.focus();
                return;
            }
            totpSubmit.disabled = true;
            let res;
            try {
                res = await fetch('/auth/login/totp', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(recoveryMode ? { recoveryCode: typed } : { code: typed })
                });
            } catch (err) {
                console.error('[loginGate] second-factor fetch error:', err);
                totpError.textContent = t('login.networkError');
                totpSubmit.disabled = false;
                return;
            }
            if (res.ok) {
                await discardBody(res);
                leave(true);
                return;
            }
            if (res.status === 429) {
                await discardBody(res);
                totpError.textContent = tooManyAttemptsMessage(res);
                totpSubmit.disabled = false;
                return;
            }
            const body = await res.json().catch(() => ({}));
            const code = body?.error?.code;
            if (code === 'PENDING_EXPIRED') {
                backToPassword(t('login.totpExpired'));
                return;
            }
            field.value = '';
            if (code === 'TOTP_UNAVAILABLE') {
                setMode(true, { focus: false });
                totpError.textContent = t('login.totpUnavailable');
                markFieldInvalid(totpRecovery, totpError);
                totpRecovery.focus();
            } else if (code === 'INVALID_CODE') {
                const left = Number(body.error.attemptsLeft);
                const base = t(recoveryMode ? 'login.totpRecoveryInvalid' : 'login.totpInvalid');
                totpError.textContent = Number.isFinite(left) && left > 0 ? `${base} ${t('login.totpAttemptsLeft', { count: left })}` : base;
                markFieldInvalid(field, totpError);
                field.focus();
            } else {
                totpError.textContent = t('login.totpFailed');
                markFieldInvalid(field, totpError);
                field.focus();
            }
            totpSubmit.disabled = false;
        };
    });
}
