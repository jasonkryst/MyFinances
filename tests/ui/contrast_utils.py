"""Measure the rendered WCAG contrast of an element's text (shared by UI tests).

The foreground and background are composited through every ancestor's
`background-color` and group `opacity`, then over the white canvas. Opaque
badge backgrounds do not stop the walk: an ancestor card can still dim the
whole badge, including its background.

Background images (gradients) are ignored; measure elements that sit on a
solid colour.
"""

_CONTRAST_JS = """
(el) => {
    const parse = (s) => {
        const m = s.match(/rgba?\\(([^)]+)\\)/);
        if (!m) return [0, 0, 0, 0];
        const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number);
        return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    };
    const over = (top, under) => {
        const a = top[3] + under[3] * (1 - top[3]);
        if (!a) return [0, 0, 0, 0];
        return [0, 1, 2].map(i =>
            (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a).concat(a);
    };
    const lum = (c) => {
        const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    let fg = parse(getComputedStyle(el).color);
    let bg = [0, 0, 0, 0];
    let opacity = 1;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
        const cs = getComputedStyle(n);
        const alpha = parseFloat(cs.opacity);
        opacity *= alpha;
        // Opacity composites the entire group, including its background.
        // Keep walking past opaque badge backgrounds to catch card opacity.
        const layer = parse(cs.backgroundColor);
        fg = over(fg, layer);
        bg = over(bg, layer);
        fg[3] *= alpha;
        bg[3] *= alpha;
    }
    const canvas = [255, 255, 255, 1];
    fg = over(fg, canvas);
    bg = over(bg, canvas);
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    return { ratio: (hi + 0.05) / (lo + 0.05), fg: fg.slice(0, 3), bg: bg.slice(0, 3), opacity };
}
"""


def text_contrast(locator):
    """{ratio, fg, bg, opacity} for the first element matched by `locator`.

    A list that re-renders between locating and measuring leaves a detached
    node, whose computed style is empty (opacity NaN); re-locate and retry
    instead of failing on a NaN ratio (seen on CI for a notifications row).
    """
    import math
    import time
    res = None
    for _ in range(10):
        res = locator.first.evaluate(_CONTRAST_JS)
        if not math.isnan(res['ratio']):
            return res
        time.sleep(0.1)
    return res


def color_contrast(c1, c2):
    """WCAG ratio between two 'rgb(...)'/'#rrggbb' colours (non-text checks)."""
    def to_rgb(c):
        c = c.strip()
        if c.startswith('#'):
            return [int(c[i:i + 2], 16) for i in (1, 3, 5)]
        return [float(v) for v in c[c.index('(') + 1:c.index(')')].replace('/', ',').split(',')[:3]]

    def lum(rgb):
        def f(v):
            v /= 255
            return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
        r, g, b = rgb
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)

    hi, lo = sorted([lum(to_rgb(c1)), lum(to_rgb(c2))], reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def set_theme(page, dark=False, high_contrast=False):
    page.evaluate(
        "([dark, hc]) => { document.body.classList.toggle('dark-mode', dark);"
        " document.body.classList.toggle('high-contrast-mode', hc); }",
        [dark, high_contrast])
