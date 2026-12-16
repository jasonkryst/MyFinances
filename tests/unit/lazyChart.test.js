const { installLazyChart, _resetLazyModuleCacheForTests } = require('../../src/lazyModules.js');

// The stand-in for window.Chart (#881): it loads the real library when the first
// chart is drawn and hands every chart created before that over to it.
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
let win, load, scripts, drawn;

class RealChart {
    constructor(item, config) { this.item = item; this.config = config; this.calls = []; drawn.push(this); }
    destroy() { this.calls.push('destroy'); }
    update(mode) { this.calls.push(['update', mode]); }
}

beforeEach(() => {
    _resetLazyModuleCacheForTests();
    drawn = [];
    scripts = 0;
    win = { matchMedia: () => ({ matches: false }) };
    RealChart.defaults = { animation: {}, transitions: { active: { animation: {} } } };
    load = () => { scripts++; return new Promise((resolve, reject) => { win.arrive = () => { win.Chart = RealChart; resolve(); }; win.fail = reject; }); };
    installLazyChart(win, load);
});
const canvas = (isConnected = true) => ({ isConnected });

test('nothing loads until a chart is drawn, and then once', async () => {
    expect(scripts).toBe(0);
    new win.Chart(canvas(), { type: 'bar' });
    new win.Chart(canvas(), { type: 'line' });
    expect(scripts).toBe(1);
    win.arrive(); await flush();
    expect(drawn.map(c => c.config.type)).toEqual(['bar', 'line']);
    expect(win.Chart).toBe(RealChart);
});

test('a chart destroyed or removed from the page before the library arrives is not drawn', async () => {
    new win.Chart(canvas(), {}).destroy();
    new win.Chart(canvas(false), {});
    win.arrive(); await flush();
    expect(drawn).toEqual([]);
});

test('a 2D context is accepted, and its canvas is the one checked', async () => {
    const ctx = { canvas: canvas() };
    new win.Chart(ctx, {});
    new win.Chart({ canvas: canvas(false) }, {});
    win.arrive(); await flush();
    expect(drawn.map(c => c.item)).toEqual([ctx]);
});

test('destroy and update reach the real chart', async () => {
    const chart = new win.Chart(canvas(), {});
    chart.update();
    win.arrive(); await flush();
    chart.update('none');
    chart.destroy();
    chart.destroy();
    expect(drawn[0].calls).toEqual([['update', 'none'], 'destroy']);
});

test('its data and options can be read before the library arrives', () => {
    const config = { data: { labels: ['a'] }, options: { responsive: true } };
    const chart = new win.Chart(canvas(), config);
    expect([chart.data, chart.options]).toEqual([config.data, config.options]);
});

test('reduced motion turns chart animation off', async () => {
    win.matchMedia = () => ({ matches: true });
    new win.Chart(canvas(), {});
    win.arrive(); await flush();
    expect(RealChart.defaults.animation).toBe(false);
    expect(RealChart.defaults.transitions.active.animation.duration).toBe(0);
});

test('a failed load leaves the chart blank and the next one tries again', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    new win.Chart(canvas(), { type: 'first' });
    win.fail(new Error('offline')); await flush();
    expect(error).toHaveBeenCalledTimes(1);
    new win.Chart(canvas(), { type: 'second' });
    expect(scripts).toBe(2);
    win.arrive(); await flush();
    expect(drawn.map(c => c.config.type)).toEqual(['second']);
    error.mockRestore();
});
