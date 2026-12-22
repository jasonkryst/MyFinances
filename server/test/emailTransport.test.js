import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';
import {
    isEmailConfigured,
    getTransport,
    requireTlsFor,
    _setTransportOverride,
    _clearTransportOverride
} from '../src/email/transport.js';

let originalHost;

beforeEach(() => {
    originalHost = process.env.SMTP_HOST;
});

afterEach(() => {
    if (originalHost === undefined) delete process.env.SMTP_HOST;
    else process.env.SMTP_HOST = originalHost;
    _clearTransportOverride();
});

test('isEmailConfigured is false when SMTP_HOST is unset', () => {
    delete process.env.SMTP_HOST;
    assert.equal(isEmailConfigured(), false);
});

test('isEmailConfigured is true when SMTP_HOST is set', () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    assert.equal(isEmailConfigured(), true);
});

test('getTransport builds a real transporter with sendMail when no override is set', () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    const transport = getTransport();
    assert.equal(typeof transport.sendMail, 'function');
});

test('getTransport returns the override once one is set, and stops once cleared', () => {
    const fake = nodemailer.createTransport({ jsonTransport: true });
    _setTransportOverride(fake);
    assert.equal(getTransport(), fake);
    _clearTransportOverride();
    assert.notEqual(getTransport(), fake);
});

test('#912: STARTTLS is required by default on a plain connection', () => {
    assert.equal(requireTlsFor({}), true);
    assert.equal(requireTlsFor({ SMTP_SECURE: 'false' }), true);
    assert.equal(requireTlsFor({ SMTP_REQUIRE_TLS: 'true' }), true);
    assert.equal(requireTlsFor({ SMTP_REQUIRE_TLS: 'yes' }), true, 'only an explicit false opts out');
});

test('#912: SMTP_REQUIRE_TLS=false opts out, and implicit TLS needs no upgrade', () => {
    assert.equal(requireTlsFor({ SMTP_REQUIRE_TLS: 'false' }), false);
    assert.equal(requireTlsFor({ SMTP_REQUIRE_TLS: ' FALSE ' }), false);
    assert.equal(requireTlsFor({ SMTP_SECURE: 'true' }), false);
});

test('#912: the real transporter carries requireTLS from the environment', () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    const saved = process.env.SMTP_REQUIRE_TLS;
    try {
        delete process.env.SMTP_REQUIRE_TLS;
        _clearTransportOverride();
        assert.equal(getTransport().options.requireTLS, true);
        process.env.SMTP_REQUIRE_TLS = 'false';
        _clearTransportOverride();
        assert.equal(getTransport().options.requireTLS, false);
    } finally {
        if (saved === undefined) delete process.env.SMTP_REQUIRE_TLS; else process.env.SMTP_REQUIRE_TLS = saved;
        _clearTransportOverride();
    }
});

test('getTransport builds a transporter with short connection/greeting/socket timeouts', () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    const transport = getTransport();
    assert.equal(transport.options.connectionTimeout, 10000);
    assert.equal(transport.options.greetingTimeout, 10000);
    assert.equal(transport.options.socketTimeout, 20000);
});
