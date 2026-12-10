// Settings -> Security tab (issue #456): change password while signed in.
// The app always runs against the PostgreSQL server (v7.0.0), so the form is
// always shown.
import { t } from './i18n.js';
import { getCsrfCookie, discardBody } from './storage.js';
import { requestLogin } from './loginGate.js';
import {
    attachPasswordStrengthMeter, newPasswordError, newPasswordErrorKind, passwordResponseMessage, showBreachCheckNote
} from './passwordUi.js';
import { markFieldInvalid, clearFieldInvalid } from './utils.js';
import { loadTwoFactorSettingsModule } from './lazyModules.js';

let meter = null;

function els() {
    return {
        form: document.getElementById('settingsChangePasswordForm'),
        username: document.getElementById('settingsSecurityUsername'),
        current: document.getElementById('settingsCurrentPassword'),
        next: document.getElementById('settingsNewPassword'),
        confirm: document.getElementById('settingsConfirmPassword'),
        error: document.getElementById('settingsChangePasswordError'),
        status: document.getElementById('settingsChangePasswordStatus'),
        submit: document.getElementById('settingsChangePasswordBtn'),
        breachNote: document.getElementById('settingsSecurityBreachNote')
    };
}

// #499: no field is linked to an old error.
function clearInvalid(e) {
    for (const field of [e.current, e.next, e.confirm]) clearFieldInvalid(field, e.error);
}

// Shows `message` and links it to `field` (aria-invalid + aria-describedby).
function showFieldError(e, field, message) {
    e.error.textContent = message;
    markFieldInvalid(field, e.error);
    field.focus();
}

function clearFields(e) {
    e.current.value = '';
    e.confirm.value = '';
    if (meter) meter.reset(); else e.next.value = '';
}

// Called each time the Settings modal opens: wipes any password left in the
// fields from a previous visit.
export function refreshSecuritySettingsPanel(app) {
    const e = els();
    if (!e.form) return;
    if (e.username) e.username.value = app?.userEmail || '';
    e.error.textContent = '';
    e.status.textContent = '';
    clearInvalid(e);
    clearFields(e);
    showBreachCheckNote(e.breachNote);
    // #682: the two-factor panel reads its own state; a failed load leaves it hidden-empty.
    loadTwoFactorSettingsModule().then(mod => mod.refreshTwoFactorPanel(app)).catch(err => console.error('[security] two-factor panel failed to load', err));
}

export function initSecuritySettings(app) {
    const e = els();
    if (!e.form || !e.current || !e.next || !e.confirm || !e.submit) return;
    meter = attachPasswordStrengthMeter(e.next, { getEmail: () => app?.userEmail || '' });

    e.form.addEventListener('submit', async (event) => {
        event.preventDefault();
        e.error.textContent = '';
        e.status.textContent = '';
        clearInvalid(e);
        if (!e.current.value) {
            showFieldError(e, e.current, t('settings.security.currentRequired'));
            return;
        }
        const email = app?.userEmail || '';
        const clientError = newPasswordError(e.next.value, e.confirm.value, email);
        if (clientError) {
            const field = newPasswordErrorKind(e.next.value, e.confirm.value, email) === 'mismatch' ? e.confirm : e.next;
            showFieldError(e, field, clientError);
            return;
        }
        if (e.next.value === e.current.value) {
            showFieldError(e, e.next, t('password.reason.unchanged'));
            return;
        }

        e.submit.disabled = true;
        try {
            let res;
            try {
                res = await fetch('/auth/change-password', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrfCookie() },
                    body: JSON.stringify({ currentPassword: e.current.value, newPassword: e.next.value })
                });
            } catch {
                e.error.textContent = t('login.networkError');
                return;
            }
            if (res.ok) {
                await discardBody(res);
                clearFields(e);
                e.status.textContent = t('settings.security.success');
                return;
            }
            if (res.status === 401) {
                await discardBody(res);
                await requestLogin(app);
                return;
            }
            const body = await res.json().catch(() => ({}));
            if (res.status === 429) {
                e.error.textContent = t('login.tooManyAttempts');
            } else if (body?.error?.code === 'INVALID_CURRENT_PASSWORD') {
                e.current.value = '';
                showFieldError(e, e.current, t('settings.security.wrongCurrent'));
            } else {
                e.error.textContent = passwordResponseMessage(body, 'settings.security.failed');
                if (body?.error?.reason) markFieldInvalid(e.next, e.error);
            }
        } finally {
            e.submit.disabled = false;
        }
    });
}
