// Settings > Security > Two-factor sign-in (#682). Lazy-loaded the first time the
// Security page opens (lazyModules.js). Turning it on is two steps: the password
// issues a secret (shown as a QR code and as typed text), then a code from the
// app turns it on and shows the recovery codes once. Turning it off and making
// new recovery codes ask for the password and a code. Every value is set with
// textContent; the secret and the recovery codes live in the page only while
// they are shown and are cleared when the panel is left or refreshed.
import { t } from './i18n.js';
import { getCsrfCookie } from './storage.js';
import { requestLogin } from './loginGate.js';
import { markFieldInvalid, clearFieldInvalid, discardBody } from './utils.js';
import { encodeQr, qrSvgPath } from './qrCode.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const byId = id => document.getElementById(id);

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

let wired = false;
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
    for (const field of [e.startPassword, e.confirmCode, e.actionPassword, e.actionCode, e.actionRecovery]) clearFieldInvalid(field, e.error);
}

function fail(e, field, message) {
    e.error.textContent = message;
    if (field) { markFieldInvalid(field, e.error); field.focus(); }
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

// Draws the otpauth link as a QR code: one path of dark runs on a white square
// (white even in the dark theme, because scanners need the contrast).
function drawQr(container, uri) {
    container.textContent = '';
    const { size, d } = qrSvgPath(encodeQr(uri));
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const bg = document.createElementNS(SVG_NS, 'rect');
    bg.setAttribute('width', String(size));
    bg.setAttribute('height', String(size));
    bg.setAttribute('fill', '#fff');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', '#000');
    svg.append(bg, path);
    container.appendChild(svg);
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

// Reads the server's state and shows the matching view. Called each time the
// Security page opens.
export async function refreshTwoFactorPanel(appRef) {
    app = appRef || app;
    const e = els();
    if (!e.panel) return;
    wire(e);
    clearErrors(e);
    e.status.textContent = '';
    action = null;
    let res;
    try {
        res = await fetch('/auth/totp/status', { credentials: 'same-origin' });
    } catch {
        e.state.textContent = t('settings.twoFactor.failed');
        view(e, 'unavailable');
        return;
    }
    if (!res.ok) {
        await discardBody(res);
        e.state.textContent = t('settings.twoFactor.failed');
        view(e, 'unavailable');
        return;
    }
    const s = await res.json();
    if (s.enabled) {
        e.state.textContent = `${t('settings.twoFactor.stateOn')} ${t('settings.twoFactor.codesLeft', { count: s.recoveryCodesRemaining })}`;
        view(e, 'on');
    } else if (!s.available) {
        e.state.textContent = t('settings.twoFactor.unavailable');
        view(e, 'unavailable');
    } else {
        e.state.textContent = t('settings.twoFactor.stateOff');
        view(e, 'off');
    }
}

function showCodes(e, codes, message) {
    currentCodes = codes.slice();
    e.codeList.textContent = '';
    for (const code of codes) {
        const li = document.createElement('li');
        li.textContent = code;
        li.setAttribute('translate', 'no');
        e.codeList.appendChild(li);
    }
    view(e, 'codes');
    e.codes.dataset.message = message || '';
    e.codeList.focus();
}

function wire(e) {
    if (wired) return;
    wired = true;

    e.enableBtn.addEventListener('click', () => {
        clearErrors(e);
        view(e, 'start');
        e.startPassword.focus();
    });
    const back = () => { clearErrors(e); refreshTwoFactorPanel(app); e.heading.focus(); };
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
        showCodes(e, res.body.recoveryCodes, 'enabled');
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
        refreshTwoFactorPanel(app).then(() => { e.status.textContent = keep; e.heading.focus(); });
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
        const field = recoveryMode ? e.actionRecovery : e.actionCode;
        const typed = field.value.trim();
        if (!typed) { fail(e, field, t(recoveryMode ? 'login.totpRecoveryRequired' : 'login.totpCodeRequired')); return; }
        e.actionSubmit.disabled = true;
        try {
            const body = { password: e.actionPassword.value, ...(recoveryMode ? { recoveryCode: typed } : { code: typed }) };
            const res = await post(action === 'disable' ? '/auth/totp/disable' : '/auth/totp/recovery-codes', body);
            if (res.status !== 200) {
                field.value = '';
                const code = res.body?.error?.code;
                fail(e, code === 'INVALID_CURRENT_PASSWORD' ? e.actionPassword : (code === 'INVALID_CODE' ? field : null), errorMessage(res, recoveryMode ? 'recovery' : 'app'));
                return;
            }
            if (action === 'disable') {
                await refreshTwoFactorPanel(app);
                e.status.textContent = t('settings.twoFactor.disabledOk');
                e.heading.focus();
            } else {
                showCodes(e, res.body.recoveryCodes, 'regenerated');
                e.status.textContent = t('settings.twoFactor.newCodesOk');
            }
        } finally {
            e.actionSubmit.disabled = false;
        }
    });
}

// Drops the secret and any recovery codes from the page (the Settings dialog closed).
export function clearTwoFactorPanel() {
    const e = els();
    if (!e.panel) return;
    view(e, 'off');
    e.state.textContent = '';
    e.status.textContent = '';
    e.error.textContent = '';
}
