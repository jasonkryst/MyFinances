import nodemailer from 'nodemailer';

let transporter = null;
let transportOverride = null;

// #912: on a plain connection (port 587 or 25) STARTTLS is required, so a
// network attacker can't strip it and read the SMTP password, reset links or
// balances. SMTP_SECURE=true is TLS from the first byte (port 465) and needs no
// upgrade. SMTP_REQUIRE_TLS=false is the explicit opt-out for a relay on your
// own network that has no TLS (and for the test mail catcher).
export function requireTlsFor(env = process.env) {
    if (env.SMTP_SECURE === 'true') return false;
    return String(env.SMTP_REQUIRE_TLS ?? '').trim().toLowerCase() !== 'false';
}

function buildTransporter() {
    const auth = process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
        : undefined;
    return nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        secure: process.env.SMTP_SECURE === 'true',
        requireTLS: requireTlsFor(),
        auth,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 20000
    });
}

export function isEmailConfigured() {
    return Boolean(process.env.SMTP_HOST);
}

export function getTransport() {
    if (transportOverride) return transportOverride;
    if (!transporter) transporter = buildTransporter();
    return transporter;
}

// Test-only: swaps in a fake/no-network transport (e.g. nodemailer's
// jsonTransport, or a hand-rolled recording object) so tests never touch
// the network. Never called from application code.
export function _setTransportOverride(transport) {
    transportOverride = transport;
}

export function _clearTransportOverride() {
    transportOverride = null;
    transporter = null;
}
