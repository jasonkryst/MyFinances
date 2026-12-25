// Debt ownership split (#272), apart from sanitizers.js so the first page
// (debtOwnership.js, used by Health) can load it without every record
// sanitizer (#965). sanitizers.js re-exports it; the server imports it from
// there. Pure: no DOM, no network.
import { sanitizeFiniteNumber } from './utils.js';

// #272: Debt ownership split. Returns null (= equal share among personIds, the
// default for every pre-existing debt) or a plain object { [personId]: fraction }
// over exactly the linked personIds, summing to 1.0. Only validated integer
// keys (taken from personIds, never from the raw object's own key list) are
// written, so __proto__/constructor keys in untrusted input can never reach
// the result.
export function sanitizeOwnershipSplit(raw, personIds) {
    const ids = Array.isArray(personIds) ? personIds : [];
    if (ids.length < 2) return null;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const out = {};
    let sum = 0;
    for (const id of ids) {
        let f = 0;
        if (Object.prototype.hasOwnProperty.call(raw, String(id)) && typeof raw[String(id)] === 'number') {
            f = sanitizeFiniteNumber(raw[String(id)], 0, { min: 0, max: 1 });
        }
        out[id] = f;
        sum += f;
    }
    if (!(sum > 0)) return null;
    if (Math.abs(sum - 1) > 0.01) {
        for (const id of ids) out[id] = out[id] / sum;
    }
    return out;
}
