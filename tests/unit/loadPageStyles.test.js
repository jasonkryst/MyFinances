const { loadPageStyles, _resetLazyModuleCacheForTests } = require('../../src/lazyModules.js');

// styles-pages.css (#881): its link starts disabled, so the browser fetches it only now.
let link;
const realDocument = global.document;

beforeEach(() => {
    _resetLazyModuleCacheForTests();
    link = { disabled: true, sheet: null };
    global.document = { getElementById: id => (id === 'pageStyles' ? link : null) };
});
afterEach(() => {
    jest.useRealTimers();
    global.document = realDocument;
});

test('enables the link once and waits for it to load', async () => {
    const first = loadPageStyles();
    expect(link.disabled).toBe(false);
    expect(loadPageStyles()).toBe(first);
    link.onload();
    await expect(first).resolves.toBeUndefined();
});

test('a failed download is reported, and the next call tries again', async () => {
    const first = loadPageStyles();
    link.onerror();
    await expect(first).rejects.toThrow('styles-pages.css');
    expect(link.disabled).toBe(true);
    const second = loadPageStyles();
    expect(link.disabled).toBe(false);
    link.onload();
    await expect(second).resolves.toBeUndefined();
});

test('gives up waiting after 10 seconds, so the app still opens', async () => {
    jest.useFakeTimers();
    const waiting = loadPageStyles();
    jest.advanceTimersByTime(10000);
    await expect(waiting).resolves.toBeUndefined();
});

test('has nothing to wait for when the styles are already in, or there is no link', async () => {
    link.sheet = {};
    await expect(loadPageStyles()).resolves.toBeUndefined();
    _resetLazyModuleCacheForTests();
    link = null;
    await expect(loadPageStyles()).resolves.toBeUndefined();
});
