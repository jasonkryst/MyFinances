// Settings > Security > Two-factor sign-in (#682). Lazy-loaded the first time the
// Security page opens (lazyModules.js), and it builds its own card, so none of
// this weighs on the first paint. Turning it on is two steps: the password
// issues a secret (shown as a QR code and as typed text), then a code from the
// app turns it on and shows the recovery codes once. Turning it off and making
// new recovery codes ask for the password and a code. Every value is set with
// textContent; the secret and the recovery codes live in the page only while
// they are shown and are cleared when their step ends.
import { t } from './i18n.js';
import { getCsrfCookie } from './storage.js';
import { requestLogin } from './loginGate.js';
import { markFieldInvalid, clearFieldInvalid, discardBody } from './utils.js';
import { drawQr } from './qrSvg.js';

const byId = id => document.getElementById(id);

// A small element builder: h('p', { class: 'x', id: 'y' }, 'text or nodes').
function h(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
        if (key === 'class') node.className = value;
        else node.setAttribute(key, value);
    }
    node.append(...children);
    return node;
}

function field(id, labelKey, inputAttrs, groupAttrs = {}) {
    return h('div', { class: 'form-group modal-form-group', ...groupAttrs },
        h('label', { for: id }, t(labelKey)), h('input', { id, class: 'form-control', ...inputAttrs }));
}

const CODE_INPUT = { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9 ]*', maxlength: '7', autocapitalize: 'none', spellcheck: 'false' };
// A password row built from the page's own <template> (the field's type lives in index.html).
function passwordField(id, labelKey) {
    const input = byId('settingsTwoFactorPasswordField').content.firstElementChild.cloneNode(true);
    input.id = id;
    return h('div', { class: 'form-group modal-form-group' }, h('label', { for: id }, t(labelKey)), input);
}

const button = (id, labelKey, cls = 'btn btn-secondary btn-small', extra = {}) => h('button', { type: 'button', id, class: cls, ...extra }, t(labelKey));

// The card's markup, in the current language. Built each time the Security page
// opens, so a changed language and a leftover half-finished step both start clean.
function buildPanel(panel) {
    panel.textContent = '';
    panel.append(
        h('h4', { id: 'settingsTwoFactorHeading', class: 'settings-security-title', tabindex: '-1' }, t('settings.twoFactor.title')),
        h('p', { class: 'modal-helper-text' }, t('settings.twoFactor.help')),
        h('p', { id: 'settingsTwoFactorState', class: 'modal-helper-text' }),
        h('p', { id: 'settingsTwoFactorError', class: 'login-gate-error', role: 'alert' }),
        h('p', { id: 'settingsTwoFactorStatus', class: 'settings-security-status', role: 'status', 'aria-live': 'polite' }),
        button('settingsTwoFactorEnableBtn', 'settings.twoFactor.enable', 'btn btn-primary btn-small hidden'),

        h('form', { id: 'settingsTwoFactorStartForm', class: 'settings-two-factor-form hidden', novalidate: '' },
            h('p', { class: 'modal-helper-text' }, t('settings.twoFactor.startIntro')),
            passwordField('settingsTwoFactorStartPassword', 'settings.twoFactor.password'),
            h('button', { type: 'submit', class: 'btn btn-primary btn-small' }, t('settings.twoFactor.continue')),
            button('settingsTwoFactorStartCancel', 'common.cancel')),

        h('form', { id: 'settingsTwoFactorConfirmForm', class: 'settings-two-factor-form hidden', novalidate: '' },
            h('p', { class: 'modal-helper-text' }, t('settings.twoFactor.scanHelp')),
            h('div', { id: 'settingsTwoFactorQr', class: 'settings-two-factor-qr', role: 'img', 'aria-label': t('settings.twoFactor.qrAlt') }),
            h('p', { class: 'modal-helper-text' }, `${t('settings.twoFactor.manualKey')} `,
                h('code', { id: 'settingsTwoFactorSecret', class: 'settings-two-factor-secret', translate: 'no' })),
            field('settingsTwoFactorConfirmCode', 'login.totpCode', CODE_INPUT),
            h('button', { type: 'submit', class: 'btn btn-primary btn-small' }, t('settings.twoFactor.turnOn')),
            button('settingsTwoFactorConfirmCancel', 'common.cancel')),

        h('div', { id: 'settingsTwoFactorCodes', class: 'settings-two-factor-codes hidden' },
            h('h5', { class: 'settings-two-factor-subtitle' }, t('settings.twoFactor.codesTitle')),
            h('p', { class: 'modal-helper-text' }, t('settings.twoFactor.codesHelp')),
            h('ol', { id: 'settingsTwoFactorCodeList', class: 'settings-two-factor-code-list', tabindex: '-1', 'aria-label': t('settings.twoFactor.codesTitle') }),
            button('settingsTwoFactorCopyBtn', 'settings.twoFactor.copy'),
            button('settingsTwoFactorDownloadBtn', 'settings.twoFactor.download'),
            button('settingsTwoFactorSavedBtn', 'settings.twoFactor.saved', 'btn btn-primary btn-small')),

        h('div', { id: 'settingsTwoFactorManage', class: 'hidden' },
            button('settingsTwoFactorNewCodesBtn', 'settings.twoFactor.newCodes'),
            button('settingsTwoFactorDisableBtn', 'settings.twoFactor.disable')),

        h('form', { id: 'settingsTwoFactorActionForm', class: 'settings-two-factor-form hidden', novalidate: '' },
            passwordField('settingsTwoFactorActionPassword', 'settings.twoFactor.password'),
            field('settingsTwoFactorActionCode', 'login.totpCode', CODE_INPUT, { id: 'settingsTwoFactorActionCodeGroup' }),
            field('settingsTwoFactorActionRecovery', 'login.totpRecoveryCode',
                { type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '14', translate: 'no' },
                { id: 'settingsTwoFactorActionRecoveryGroup', class: 'form-group modal-form-group hidden' }),
            h('button', { type: 'submit', id: 'settingsTwoFactorActionSubmit', class: 'btn btn-primary btn-small' }),
            button('settingsTwoFactorActionToggle', 'settings.twoFactor.useRecovery', 'link-btn'),
            button('settingsTwoFactorActionCancel', 'common.cancel'))
    );
}

function els() {
    return {
        panel: byId('settingsTwoFactor'), heading: byId('settingsTwoFactorHeading'),
        state: byId('settingsTwoFactorState'), error: byId('settingsTwoFactorError'), status: byId('settingsTwoFactorStatus'),
        enableBtn: byId('settingsTwoFactorEnableBtn'),
        startForm: byId('settingsTwoFactorStartForm'), startPassword: byId('settingsTwoFactorStartPassword'), startCancel: byId('settingsTwoFactorStartCancel'),
        confirmForm: byId('settingsTwoFactorConfirmForm'), qr: byId('settingsTwoFactorQr'), secret: byId('settingsTwoFactorSecret'),
        confirmCode: byId('settingsTwoFactorConfirmCode'), confirmCancel: byId('settingsTwoFactorConfirmCancel'),
        codes: byId('settingsTwoFactorCodes'), codeList: byId('settingsTwoFactorCodeList'),
        copyBtn: byId('settingsTwoFactorCopyBtn'), downloadBtn: byId('settingsTwoFactorDownloadBtn'), savedBtn: byId('settingsTwoFactorSavedBtn'),
        manage: byId('settingsTwoFactorManage'), newCodesBtn: byId('settingsTwoFactorNewCodesBtn'), disableBtn: byId('settingsTwoFactorDisableBtn'),
        actionForm: byId('settingsTwoFactorActionForm'), actionPassword: byId('settingsTwoFactorActionPassword'),
        actionCodeGroup: byId('settingsTwoFactorActionCodeGroup'), actionCode: byId('settingsTwoFactorActionCode'),
        actionRecoveryGroup: byId('settingsTwoFactorActionRecoveryGroup'), actionRecovery: byId('settingsTwoFactorActionRecovery'),
        actionToggle: byId('settingsTwoFactorActionToggle'), actionSubmit: byId('settingsTwoFactorActionSubmit'),
        actionCancel: byId('settingsTwoFactorActionCancel')
    };
}

let app = null;
let action = null; // 'disable' | 'recovery' while the action form is open
let recoveryMode = false;
let currentCodes = [];

async function post(path, body) {
    const send = () => fetch(path, {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrfCookie() },
        body: JSON.stringify(body || {})
    });
    let res;
    try {
        res = await send();
        if (res.status === 401) {
            await discardBody(res);
            await requestLogin(app);
            res = await send();
        }
    } catch {
        return { status: 0, body: null };
    }
    let json = null;
    try { json = await res.json(); } catch { /* an empty body */ }
    return { status: res.status, body: json };
}

function clearErrors(e) {
    e.error.textContent = '';
    for (const f of [e.startPassword, e.confirmCode, e.actionPassword, e.actionCode, e.actionRecovery]) clearFieldInvalid(f, e.error);
}

function fail(e, target, message) {
    e.error.textContent = message;
    if (target) { markFieldInvalid(target, e.error); target.focus(); }
}

// One place for the messages the second-factor routes answer with.
function errorMessage(res, kind) {
    const code = res.body?.error?.code;
    if (res.status === 0) return t('login.networkError');
    if (res.status === 429) return t('login.tooManyAttempts');
    switch (code) {
        case 'INVALID_CURRENT_PASSWORD': return t('settings.twoFactor.wrongPassword');
        case 'INVALID_CODE': return t(kind === 'recovery' ? 'login.totpRecoveryInvalid' : 'settings.twoFactor.wrongCode');
        case 'NO_ENROLMENT': return t('settings.twoFactor.noEnrolment');
        case 'ALREADY_ENABLED': return t('settings.twoFactor.alreadyOn');
        case 'NOT_ENABLED': return t('settings.twoFactor.notOn');
        case 'NOT_CONFIGURED': return t('settings.twoFactor.unavailable');
        case 'TOTP_UNAVAILABLE': return t('login.totpUnavailable');
        default: return t('settings.twoFactor.failed');
    }
}

// Which part of the panel is showing: 'off', 'on', 'start', 'scan', 'codes',
// 'action' or 'unavailable'.
function view(e, name) {
    e.enableBtn.classList.toggle('hidden', name !== 'off');
    e.startForm.classList.toggle('hidden', name !== 'start');
    e.confirmForm.classList.toggle('hidden', name !== 'scan');
    e.codes.classList.toggle('hidden', name !== 'codes');
    e.manage.classList.toggle('hidden', name !== 'on');
    e.actionForm.classList.toggle('hidden', name !== 'action');
    // The secret and the codes are not kept anywhere once their step is left.
    if (name !== 'scan') { e.qr.textContent = ''; e.secret.textContent = ''; e.confirmCode.value = ''; }
    if (name !== 'codes') { e.codeList.textContent = ''; currentCodes = []; }
    if (name !== 'start') e.startPassword.value = '';
    if (name !== 'action') { e.actionPassword.value = ''; e.actionCode.value = ''; e.actionRecovery.value = ''; }
}

function setActionMode(e, recovery) {
    recoveryMode = recovery;
    e.actionCodeGroup.classList.toggle('hidden', recovery);
    e.actionRecoveryGroup.classList.toggle('hidden', !recovery);
    e.actionToggle.textContent = t(recovery ? 'settings.twoFactor.useApp' : 'settings.twoFactor.useRecovery');
}

// Builds the card, reads the server's state and shows the matching view. Called
// each time the Security page opens.
export async function refreshTwoFactorPanel(appRef) {
    app = appRef || app;
    const panel = byId('settingsTwoFactor');
    if (!panel) return;
    buildPanel(panel);
    const e = els();
    wire(e);
    action = null;
    view(e, 'unavailable');
    let res;
    try {
        res = await fetch('/auth/totp/status', { credentials: 'same-origin' });
    } catch {
        e.state.textContent = t('settings.twoFactor.failed');
        return;
    }
    if (!res.ok) {
        await discardBody(res);
        e.state.textContent = t('settings.twoFactor.failed');
        return;
    }
    const s = await res.json();
    if (s.enabled) {
        e.state.textContent = `${t('settings.twoFactor.stateOn')} ${t('settings.twoFactor.codesLeft', { count: s.recoveryCodesRemaining })}`;
        view(e, 'on');
    } else if (!s.available) {
        e.state.textContent = t('settings.twoFactor.unavailable');
    } else {
        e.state.textContent = t('settings.twoFactor.stateOff');
        view(e, 'off');
    }
}

function showCodes(e, codes) {
    currentCodes = codes.slice();
    e.codeList.textContent = '';
    for (const code of codes) {
        const li = document.createElement('li');
        li.textContent = code;
        li.setAttribute('translate', 'no');
        e.codeList.appendChild(li);
    }
    view(e, 'codes');
    e.codeList.focus();
}

function wire(e) {
    e.enableBtn.addEventListener('click', () => {
        clearErrors(e);
        view(e, 'start');
        e.startPassword.focus();
    });
    const back = () => { refreshTwoFactorPanel(app).then(() => byId('settingsTwoFactorHeading')?.focus()); };
    e.startCancel.addEventListener('click', back);
    e.confirmCancel.addEventListener('click', async () => {
        await post('/auth/totp/cancel');
        back();
    });

    e.startForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearErrors(e);
        if (!e.startPassword.value) { fail(e, e.startPassword, t('settings.twoFactor.passwordRequired')); return; }
        const res = await post('/auth/totp/setup', { password: e.startPassword.value });
        if (res.status !== 200) {
            fail(e, res.body?.error?.code === 'INVALID_CURRENT_PASSWORD' ? e.startPassword : null, errorMessage(res));
            return;
        }
        view(e, 'scan');
        e.secret.textContent = res.body.secret.replace(/(.{4})/g, '$1 ').trim();
        drawQr(e.qr, res.body.otpauthUri);
        e.confirmCode.focus();
    });

    e.confirmForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearErrors(e);
        const code = e.confirmCode.value.trim();
        if (!code) { fail(e, e.confirmCode, t('login.totpCodeRequired')); return; }
        const res = await post('/auth/totp/confirm', { code });
        if (res.status !== 200) {
            e.confirmCode.value = '';
            fail(e, res.body?.error?.code === 'INVALID_CODE' ? e.confirmCode : null, errorMessage(res));
            return;
        }
        e.state.textContent = t('settings.twoFactor.stateOn');
        showCodes(e, res.body.recoveryCodes);
        e.status.textContent = t('settings.twoFactor.enabledOk');
    });

    e.copyBtn.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(currentCodes.join('\n'));
            e.status.textContent = t('settings.twoFactor.copied');
        } catch {
            e.status.textContent = t('settings.twoFactor.copyFailed');
        }
    });
    e.downloadBtn.addEventListener('click', () => {
        const text = `${t('settings.twoFactor.fileHeader')}\n\n${currentCodes.join('\n')}\n`;
        const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'myfinances-recovery-codes.txt';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    });
    e.savedBtn.addEventListener('click', () => {
        const keep = e.status.textContent;
        refreshTwoFactorPanel(app).then(() => {
            const fresh = els();
            fresh.status.textContent = keep;
            fresh.heading.focus();
        });
    });

    const openAction = (kind) => {
        clearErrors(e);
        e.status.textContent = '';
        action = kind;
        view(e, 'action');
        setActionMode(e, false);
        e.actionSubmit.textContent = t(kind === 'disable' ? 'settings.twoFactor.confirmDisable' : 'settings.twoFactor.confirmNewCodes');
        e.actionPassword.focus();
    };
    e.disableBtn.addEventListener('click', () => openAction('disable'));
    e.newCodesBtn.addEventListener('click', () => openAction('recovery'));
    e.actionCancel.addEventListener('click', back);
    e.actionToggle.addEventListener('click', () => {
        setActionMode(e, !recoveryMode);
        clearErrors(e);
        (recoveryMode ? e.actionRecovery : e.actionCode).focus();
    });

    e.actionForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearErrors(e);
        if (!e.actionPassword.value) { fail(e, e.actionPassword, t('settings.twoFactor.passwordRequired')); return; }
        const target = recoveryMode ? e.actionRecovery : e.actionCode;
        const typed = target.value.trim();
        if (!typed) { fail(e, target, t(recoveryMode ? 'login.totpRecoveryRequired' : 'login.totpCodeRequired')); return; }
        e.actionSubmit.disabled = true;
        try {
            const body = { password: e.actionPassword.value, ...(recoveryMode ? { recoveryCode: typed } : { code: typed }) };
            const res = await post(action === 'disable' ? '/auth/totp/disable' : '/auth/totp/recovery-codes', body);
            if (res.status !== 200) {
                target.value = '';
                const code = res.body?.error?.code;
                fail(e, code === 'INVALID_CURRENT_PASSWORD' ? e.actionPassword : (code === 'INVALID_CODE' ? target : null), errorMessage(res, recoveryMode ? 'recovery' : 'app'));
                return;
            }
            if (action === 'disable') {
                await refreshTwoFactorPanel(app);
                const fresh = els();
                fresh.status.textContent = t('settings.twoFactor.disabledOk');
                fresh.heading.focus();
            } else {
                showCodes(e, res.body.recoveryCodes);
                e.status.textContent = t('settings.twoFactor.newCodesOk');
            }
        } finally {
            e.actionSubmit.disabled = false;
        }
    });
}
