import { updateAccountMenuEmail } from './ui.js';
import { t, plural } from './i18n.js';
import { parseRetryAfterMinutes, markFieldInvalid, clearFieldInvalid, discardBody } from './utils.js';
import {
    attachPasswordStrengthMeter, newPasswordError, newPasswordErrorKind, passwordResponseMessage, showBreachCheckNote
} from './passwordUi.js';
import { makeBackgroundInert, rememberFocus, restoreFocus } from './overlayFocus.js';

// All gate text is localized (#456): static labels via data-i18n in
// index.html, dynamic messages via t() here. The strength meter is attached
// only where a password is *set* (first-run setup, reset link), never to the
// sign-in form.

// A 429's message, with the minutes left when the server says (Retry-After,
// or RateLimit-Reset): "Too many attempts. Try again in 12 minutes."
export function tooManyAttemptsMessage(res) {
    const headers = res?.headers;
    const minutes = headers
        ? parseRetryAfterMinutes(headers.get('Retry-After') ?? headers.get('RateLimit-Reset'))
        : null;
    return minutes ? plural('login.tooManyAttemptsIn', minutes, { count: minutes }) : t('login.tooManyAttempts');
}

// `options.needsSetup` (boolean) skips the setup-status request when the
// caller already knows the answer: init()'s probeServer() just asked, and that
// route is rate-limited (20 requests per 15 minutes).
// One shared in-flight login request: several saves failing with 401 at once
// must open a single gate (one set of handlers, one setup-status request).
// showLoginGate resolves after sign-in, which clears the slot.
let _loginPromise = null;
// Every caller must go through here (never showLoginGate directly): a second
// showLoginGate while a gate is open replaces form.onsubmit, so the first
// promise would never resolve. `options` is forwarded to showLoginGate.
export function requestLogin(app, options = {}) {
    if (!_loginPromise) {
        // #491: after a mid-session sign-in, return focus to the control the
        // user was on (it may still be disabled while its save is retried;
        // restoreFocus waits for it). At boot there's nothing to return to.
        const returnTo = rememberFocus(document.getElementById('loginGate'));
        _loginPromise = showLoginGate(app, options).finally(() => { _loginPromise = null; });
        _loginPromise.then(() => restoreFocus(returnTo), () => {});
    }
    return _loginPromise;
}

async function resolveNeedsSetup(options) {
    let needsSetup = false;
    if (typeof options.needsSetup === 'boolean') {
        needsSetup = options.needsSetup;
    } else {
        try {
            const statusRes = await fetch('/auth/setup-status');
            if (statusRes.ok) {
                const data = await statusRes.json();
                needsSetup = data.needsSetup === true;
            } else {
                await discardBody(statusRes);
            }
        } catch (err) {
            console.error('[loginGate] setup-status fetch error:', err);
        }
    }
    return needsSetup;
}

function getLoginGateElements() {
    const gate = document.getElementById('loginGate');
    const form = document.getElementById('loginGateForm');
    const emailInput = document.getElementById('loginGateEmail');
    const passwordInput = document.getElementById('loginGatePassword');
    const confirmGroup = document.getElementById('loginGateConfirmGroup');
    const confirmInput = document.getElementById('loginGateConfirm');
    const subtitleEl = document.getElementById('loginGateSubtitle');
    const submitBtn = document.getElementById('loginGateSubmit');
    const errorEl = document.getElementById('loginGateError');

    const forgotLink = document.getElementById('loginGateForgotLink');
    const forgotBtn = document.getElementById('loginGateForgotBtn');
    const forgotForm = document.getElementById('loginGateForgotForm');
    const forgotEmailInput = document.getElementById('loginGateForgotEmail');
    const forgotError = document.getElementById('loginGateForgotError');
    const forgotBack = document.getElementById('loginGateForgotBack');
    const resetForm = document.getElementById('loginGateResetForm');
    const resetPassword = document.getElementById('loginGateResetPassword');
    const resetConfirm = document.getElementById('loginGateResetConfirm');
    const resetError = document.getElementById('loginGateResetError');
    const totpForm = document.getElementById('loginGateTotpForm');
    const totpIntro = document.getElementById('loginGateTotpIntro');
    const totpCode = document.getElementById('loginGateTotpCode');
    const totpCodeGroup = document.getElementById('loginGateTotpCodeGroup');
    const totpRecovery = document.getElementById('loginGateTotpRecovery');
    const totpRecoveryGroup = document.getElementById('loginGateTotpRecoveryGroup');
    const totpError = document.getElementById('loginGateTotpError');
    const totpSubmit = document.getElementById('loginGateTotpSubmit');
    const totpToggle = document.getElementById('loginGateTotpToggle');
    const totpBack = document.getElementById('loginGateTotpBack');
    return { gate, form, emailInput, passwordInput, confirmGroup, confirmInput, subtitleEl, submitBtn, errorEl, forgotLink, forgotBtn, forgotForm, forgotEmailInput, forgotError, forgotBack, resetForm, resetPassword, resetConfirm, resetError,
        totpForm, totpIntro, totpCode, totpCodeGroup, totpRecovery, totpRecoveryGroup, totpError, totpSubmit, totpToggle, totpBack };
}

function createModeSwitcher(els) {
    const { form, forgotLink, forgotForm, resetForm, totpForm } = els;
function showMode(mode) {
    const loginVisible = mode === 'login';
    const forgotVisible = mode === 'forgot';
    const resetVisible = mode === 'reset';
    form.classList.toggle('hidden', !loginVisible);
    if (totpForm) totpForm.classList.toggle('hidden', mode !== 'totp');
    if (forgotLink) forgotLink.classList.toggle('hidden', !loginVisible);
    if (forgotForm) forgotForm.classList.toggle('hidden', !forgotVisible);
    if (resetForm) resetForm.classList.toggle('hidden', !resetVisible);
}
    return showMode;
}

function prepareLoginGateFields(els, needsSetup, resetToken, showMode) {
    const { gate, emailInput, passwordInput, confirmGroup, confirmInput, subtitleEl, submitBtn, errorEl, forgotEmailInput, forgotError, resetPassword, resetConfirm, resetError } = els;
    if (needsSetup) {
        subtitleEl.textContent = t('login.subtitleCreate');
        confirmGroup.classList.remove('hidden');
        confirmInput.required = true;
        submitBtn.textContent = t('login.createAccount');
        passwordInput.autocomplete = 'new-password';
        attachPasswordStrengthMeter(passwordInput, { getEmail: () => emailInput.value });
        showBreachCheckNote(document.getElementById('loginGateSetupBreachNote'));
    }
    if (resetToken && resetPassword) {
        attachPasswordStrengthMeter(resetPassword);
        showBreachCheckNote(document.getElementById('loginGateResetBreachNote'));
    }

    showMode(resetToken ? 'reset' : 'login');

    // #499: a fresh gate starts with no field marked invalid.
    for (const [field, err] of [[emailInput, errorEl], [passwordInput, errorEl], [confirmInput, errorEl],
        [forgotEmailInput, forgotError], [resetPassword, resetError], [resetConfirm, resetError]]) {
        clearFieldInvalid(field, err);
    }
}

function openLoginGate(els, resetToken) {
    const { gate, emailInput, resetPassword } = els;
    // #731: other overlays (the phone More sheet) close first. Before
    // makeBackgroundInert: an open sheet has made the gate inert, and only its
    // own release removes that.
    document.dispatchEvent(new CustomEvent('mf:gate-shown'));
    gate.classList.add('flex-visible');
    gate.classList.remove('hidden');
    // #464: nothing behind the gate is reachable by Tab or screen readers.
    const releaseBackground = makeBackgroundInert(gate);
    setTimeout(() => (resetToken ? resetPassword?.focus() : emailInput.focus()), 0);
    return releaseBackground;
}

function wireForgotPassword(els, showMode) {
    const { form, emailInput, submitBtn, forgotBtn, forgotForm, forgotEmailInput, forgotError, forgotBack } = els;
    // Forgot-password toggle
    if (forgotBtn) {
        forgotBtn.addEventListener('click', () => {
            showMode('forgot');
            setTimeout(() => forgotEmailInput?.focus(), 0);
        });
    }
    if (forgotBack) {
        forgotBack.addEventListener('click', () => {
            showMode('login');
            setTimeout(() => emailInput.focus(), 0);
        });
    }

    // Forgot-password form submission — always shows confirmation, never reveals account existence
    if (forgotForm) {
        forgotForm.onsubmit = async (e) => {
            e.preventDefault();
            if (forgotError) forgotError.textContent = '';
            clearFieldInvalid(forgotEmailInput, forgotError);
            const email = forgotEmailInput?.value?.trim() || '';
            if (!email || !email.includes('@')) {
                if (forgotError) forgotError.textContent = t('login.invalidEmail');
                markFieldInvalid(forgotEmailInput, forgotError);
                return;
            }
            const submitBtn = forgotForm.querySelector('[type="submit"]');
            if (submitBtn) submitBtn.disabled = true;
            let res;
            try {
                res = await fetch('/auth/forgot-password', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email })
                });
            } catch (_) { /* ignore network errors — always show success */ }
            await discardBody(res);
            if (res?.status === 429) {
                if (forgotError) forgotError.textContent = tooManyAttemptsMessage(res);
                if (submitBtn) submitBtn.disabled = false;
                return;
            }
            const msg = document.createElement('p');
            msg.textContent = t('login.resetSent');
            forgotForm.replaceChildren(msg);
        };
    }
}

function wireResetPassword(els, resetToken, showMode) {
    const { form, submitBtn, resetForm, resetPassword, resetConfirm, resetError } = els;
    // Reset-password form submission
    if (resetForm && resetToken) {
        resetForm.onsubmit = async (e) => {
            e.preventDefault();
            if (resetError) resetError.textContent = '';
            clearFieldInvalid(resetPassword, resetError);
            clearFieldInvalid(resetConfirm, resetError);
            const clientError = newPasswordError(resetPassword.value, resetConfirm.value);
            if (clientError) {
                if (resetError) resetError.textContent = clientError;
                markFieldInvalid(newPasswordErrorKind(resetPassword.value, resetConfirm.value) === 'mismatch'
                    ? resetConfirm : resetPassword, resetError);
                return;
            }
            const submitBtn = resetForm.querySelector('[type="submit"]');
            if (submitBtn) submitBtn.disabled = true;
            let res;
            try {
                res = await fetch('/auth/reset-password', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ token: resetToken, newPassword: resetPassword.value })
                });
            } catch (_) {
                if (resetError) resetError.textContent = t('login.networkError');
                if (submitBtn) submitBtn.disabled = false;
                return;
            }
            if (!res.ok) {
                const body = await res.json().catch(() => ({}));
                if (resetError) {
                    resetError.textContent = res.status === 429
                        ? tooManyAttemptsMessage(res)
                        : passwordResponseMessage(body, 'login.resetFailed');
                    if (res.status !== 429 && body?.error?.reason) markFieldInvalid(resetPassword, resetError);
                }
                if (submitBtn) submitBtn.disabled = false;
                return;
            }
            await discardBody(res);
            window.history.replaceState({}, '', window.location.pathname);
            const successMsg = document.createElement('p');
            successMsg.textContent = t('login.resetSuccess');
            resetForm.replaceChildren(successMsg);
            setTimeout(() => showMode('login'), 2000);
        };
    }
}

async function registerFirstAccount(els) {
    const { emailInput, passwordInput, confirmInput, submitBtn, errorEl } = els;
    const clientError = newPasswordError(passwordInput.value, confirmInput.value, emailInput.value);
    if (clientError) {
        errorEl.textContent = clientError;
        markFieldInvalid(newPasswordErrorKind(passwordInput.value, confirmInput.value, emailInput.value) === 'mismatch'
            ? confirmInput : passwordInput, errorEl);
        submitBtn.disabled = false;
        return false;
    }
    let res;
    try {
        res = await fetch('/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: emailInput.value.trim(), password: passwordInput.value })
        });
    } catch (err) {
        console.error('[loginGate] register fetch error:', err);
        errorEl.textContent = t('login.networkError');
        submitBtn.disabled = false;
        return false;
    }
    if (!res.ok) {
        if (res.status === 429 || res.status === 409) await discardBody(res);
        if (res.status === 429) {
            errorEl.textContent = tooManyAttemptsMessage(res);
        } else if (res.status === 409) {
            errorEl.textContent = t('login.accountExists');
            markFieldInvalid(emailInput, errorEl);
        } else {
            const body = await res.json().catch(() => ({}));
            errorEl.textContent = passwordResponseMessage(body, 'login.createFailed');
            if (body?.error?.reason) markFieldInvalid(passwordInput, errorEl);
        }
        submitBtn.disabled = false;
        return false;
    }
    await discardBody(res);
    return true;
}

async function signInWithPassword(els) {
    const { emailInput, passwordInput, submitBtn, errorEl } = els;
    let res;
    try {
        res = await fetch('/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: emailInput.value.trim(), password: passwordInput.value })
        });
    } catch (err) {
        console.error('[loginGate] fetch error:', err);
        errorEl.textContent = t('login.networkError');
        submitBtn.disabled = false;
        return false;
    }
    console.warn('[loginGate] /auth/login status:', res.status);
    // #682: a correct password for an account with two-factor sign-in on is not a
    // sign-in yet; the server answers totpRequired and sets only a short-lived ticket.
    if (res.ok) {
        const body = await res.json().catch(() => ({}));
        if (body && body.totpRequired === true) return 'totp';
    } else {
        await discardBody(res);
    }
    if (!res.ok) {
        if (res.status === 429) {
            errorEl.textContent = tooManyAttemptsMessage(res);
        } else {
            errorEl.textContent = t('login.invalidCredentials');
            // The message doesn't say which of the two was wrong
            // (no account enumeration); the password is the field
            // the user retypes.
            markFieldInvalid(passwordInput, errorEl);
        }
        submitBtn.disabled = false;
        return false;
    }
    return true;
}

// #682: the second step of sign-in, shown after a correct password when the
// account has two-factor sign-in on. Resolves to true once the server accepts
// the code (the session cookie is set by then) and to false when the person
// goes back to the password step. A wrong code keeps the form, clears the field
// and says how many tries are left; an expired or used-up sign-in returns to
// the password step.
function completeSecondFactor(els, showMode) {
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

async function waitForSignIn(app, els, needsSetup, releaseBackground, showMode) {
    const { gate, form, emailInput, passwordInput, confirmInput, submitBtn, errorEl } = els;
    await new Promise((resolve) => {
        form.onsubmit = async (event) => {
            event.preventDefault();
            errorEl.textContent = '';
            for (const field of [emailInput, passwordInput, confirmInput]) clearFieldInvalid(field, errorEl);
            submitBtn.disabled = true;

            let signedIn = needsSetup ? await registerFirstAccount(els) : await signInWithPassword(els);
            if (signedIn === 'totp') signedIn = await completeSecondFactor(els, showMode);
            if (!signedIn) return;

            form.onsubmit = null;
            for (const field of [emailInput, passwordInput, confirmInput]) clearFieldInvalid(field, errorEl);
            gate.classList.add('hidden');
            gate.classList.remove('flex-visible');
            releaseBackground();
            // Store the logged-in email so the account menu can display it
            if (app && emailInput.value) {
                app.userEmail = emailInput.value.trim();
                updateAccountMenuEmail(app);
            }
            resolve();
        };
    });
}

export async function showLoginGate(app, options = {}) {
    const needsSetup = await resolveNeedsSetup(options);

    const els = getLoginGateElements();

    // Determine initial mode from URL
    const urlParams = new URLSearchParams(window.location.search);
    const resetToken = urlParams.get('reset_token');

    const showMode = createModeSwitcher(els);
    prepareLoginGateFields(els, needsSetup, resetToken, showMode);
    const releaseBackground = openLoginGate(els, resetToken);
    wireForgotPassword(els, showMode);
    wireResetPassword(els, resetToken, showMode);
    await waitForSignIn(app, els, needsSetup, releaseBackground, showMode);
}
