// Draws a QR code as an inline SVG (#682). Kept apart from the Settings panel's
// network code: the SVG namespace below is an identifier, not a request. The
// code is one path of dark runs on a white square, white even in the dark theme
// because scanners need the contrast. No styles are set inline (the CSP forbids
// them): only presentation attributes.
import { encodeQr, qrSvgPath } from './qrCode.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function drawQr(container, text) {
    container.textContent = '';
    const { size, d } = qrSvgPath(encodeQr(text));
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
