/**
 * focusSoon (overlayFocus.js): a dialog's delayed first-field focus must
 * never pull focus from a field the user (or a test) already moved to
 * inside the same dialog. That race put typing into the wrong field and
 * let Enter save the Ledger override dialog on slow CI runners.
 */
import { jest } from '@jest/globals';
import { focusSoon } from '../../src/overlayFocus.js';

function el(name, dialog = null, tagName = 'INPUT') {
    const node = {
        name, tagName, isContentEditable: false, isConnected: true, focused: 0,
        focus() { node.focused += 1; globalThis.document.activeElement = node; },
        closest: () => dialog,
    };
    return node;
}
function dialogBox() {
    const members = new Set();
    return { members, contains: n => n === dialogBox || members.has(n), add(n) { members.add(n); return n; } };
}

beforeEach(() => {
    jest.useFakeTimers();
    globalThis.document = { activeElement: null };
});
afterEach(() => {
    jest.useRealTimers();
    delete globalThis.document;
});

test('focuses the target when focus is still outside the dialog', () => {
    const box = dialogBox();
    const target = box.add(el('first', box));
    globalThis.document.activeElement = el('opener');
    focusSoon(target);
    jest.advanceTimersByTime(30);
    expect(target.focused).toBe(1);
});

test('focuses the target when focus is on the dialog itself', () => {
    const box = dialogBox();
    const target = box.add(el('first', box));
    globalThis.document.activeElement = box;
    focusSoon(target, 50);
    jest.advanceTimersByTime(50);
    expect(target.focused).toBe(1);
});

test('leaves focus alone when another field in the same dialog already has it', () => {
    const box = dialogBox();
    const target = box.add(el('first', box));
    const other = box.add(el('tags', box));
    globalThis.document.activeElement = el('opener');
    focusSoon(target);
    globalThis.document.activeElement = other; // the user moves before the timer fires
    jest.advanceTimersByTime(30);
    expect(target.focused).toBe(0);
    expect(globalThis.document.activeElement).toBe(other);
});

test('does nothing before the delay', () => {
    const target = el('first');
    focusSoon(target, 30);
    jest.advanceTimersByTime(29);
    expect(target.focused).toBe(0);
});

test('a function target is resolved when the timer fires', () => {
    let late = null;
    focusSoon(() => late);
    late = el('late');
    jest.advanceTimersByTime(30);
    expect(late.focused).toBe(1);
});

test('a missing or detached target is ignored', () => {
    const gone = el('gone');
    gone.isConnected = false;
    expect(() => { focusSoon(null); focusSoon(() => undefined); focusSoon(gone); jest.advanceTimersByTime(30); }).not.toThrow();
    expect(gone.focused).toBe(0);
});

test('a target outside any dialog is focused as before', () => {
    const target = el('plain', null);
    globalThis.document.activeElement = el('elsewhere');
    focusSoon(target);
    jest.advanceTimersByTime(30);
    expect(target.focused).toBe(1);
});

test('a button in the dialog holding focus does not stop the move to the first field', () => {
    // e.g. a dialog that focuses Cancel first, then its field (reconcile resume, #422)
    const box = dialogBox();
    const target = box.add(el('balance', box));
    globalThis.document.activeElement = box.add(el('cancel', box, 'BUTTON'));
    focusSoon(target);
    jest.advanceTimersByTime(30);
    expect(target.focused).toBe(1);
});

test('a select or textarea in use counts as a field', () => {
    for (const tag of ['SELECT', 'TEXTAREA']) {
        const box = dialogBox();
        const target = box.add(el('first', box));
        globalThis.document.activeElement = null;
        focusSoon(target);
        globalThis.document.activeElement = box.add(el('other', box, tag));
        jest.advanceTimersByTime(30);
        expect(target.focused).toBe(0);
    }
});

test('a field that already had focus when the dialog opened does not hold it (a reopened dialog)', () => {
    // A static dialog reopened with focus left in its end-date field from last time.
    const box = dialogBox();
    const target = box.add(el('balance', box));
    globalThis.document.activeElement = box.add(el('endDate', box));
    focusSoon(target);
    jest.advanceTimersByTime(30);
    expect(target.focused).toBe(1);
});

test('no module focuses a dialog field on a bare timer (use focusSoon)', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    // Not dialogs, or focus owned by their own flow: the sign-in screens, the
    // unreachable-server gate, the command palette, and inline row edits.
    const ALLOWED = new Set(['loginGate.js', 'serverUnreachableGate.js', 'commandPalette.js', 'accounts.js']);
    const bare = /setTimeout\(\s*\(\)\s*=>[^;]*\.focus\(\)/;
    const offenders = readdirSync('src').filter(f => f.endsWith('.js') && !ALLOWED.has(f))
        .filter(f => bare.test(readFileSync(`src/${f}`, 'utf8')));
    expect(offenders).toEqual([]);
});
