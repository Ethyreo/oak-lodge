// Encode only the JSON billing map, never timestamps or other Firestore types.
// The reserved key also makes earlier clients reject a packed restore as an invalid month.
async function transform(bytes, stream) {
    const out = new Blob([bytes]).stream().pipeThrough(stream);
    return new Uint8Array(await new Response(out).arrayBuffer());
}

const safe = value => value === null || ['string','boolean'].includes(typeof value) || Number.isFinite(value)
    || (typeof value === 'object' && (Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype)
        && Object.values(value).every(safe));

export async function packHistory(before) {
    if (!before?.monthlyRecords || !globalThis.CompressionStream || !globalThis.DecompressionStream) return before;
    if (!safe(before.monthlyRecords)) return before;
    const bytes = new TextEncoder().encode(JSON.stringify(before.monthlyRecords));
    if (bytes.length < 768 || bytes.length > 2000000) return before;
    try {
        const zipped = await transform(bytes, new CompressionStream('gzip'));
        let binary = '';
        for (let i = 0; i < zipped.length; i += 8192) binary += String.fromCharCode(...zipped.subarray(i,i+8192));
        const packed = btoa(binary);
        if (packed.length + 100 < bytes.length) return { ...before, monthlyRecords: { gzipV1: packed } };
    } catch { /* Save the original full version if compression is unavailable. */ }
    return before;
}

export async function unpackHistory(before) {
    const map = before?.monthlyRecords;
    if (!map || !Object.hasOwn(map,'gzipV1')) return before;
    if (Object.keys(map).some(k => !['gzipV1','depth'].includes(k)) ||
        ('depth' in map && (!Number.isInteger(map.depth) || map.depth < 1 || map.depth > maxDepth)) ||
        typeof map.gzipV1 !== 'string') throw new Error('Invalid version.');
    const raw = Uint8Array.from(atob(map.gzipV1), char => char.charCodeAt(0));
    const reader = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let length = 0, text = '';
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > 2000000) { await reader.cancel(); throw new Error('Invalid version size.'); }
        text += decoder.decode(value, { stream: true });
    }
    const monthlyRecords = JSON.parse(text + decoder.decode());
    if (!monthlyRecords || Array.isArray(monthlyRecords) || typeof monthlyRecords !== 'object') throw new Error('Invalid version.');
    return { ...before, monthlyRecords };
}

// Cap the number of reverse steps. The next save after 23 changes keeps a
// complete checkpoint. No extra read, sequence document or background job.
const maxDepth = 23;

function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

export function sameData(a, b) {
    return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

async function signature(next, prior) {
    const data = new TextEncoder().encode(JSON.stringify(canonical([next, prior])));
    const hash = await crypto.subtle.digest('SHA-256', data);
    return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

// Replace whole changed months (including payments and readings). Separate
// deleted keys from null values. No path traversal or arbitrary assignments.
function difference(prior, next) {
    const put = Object.entries(prior).filter(([key, value]) => !Object.hasOwn(next, key) || !sameData(value, next[key]));
    const remove = Object.keys(next).filter(key => !Object.hasOwn(prior, key));
    return [put, remove];
}

function apply(next, [put, remove]) {
    const values = new Map(Object.entries(next));
    for (const key of remove) values.delete(key);
    for (const [key, value] of put) values.set(key, value);
    return Object.fromEntries(values);
}

export async function encodeChange(original, next) {
    const prior = await unpackHistory(original);
    if (sameData(prior, next)) return null;
    const current = await packHistory(next);
    const full = { current, before: original === prior ? await packHistory(prior) : original };
    const depth = original.monthlyRecords?.depth ?? 0;
    if (current === next || !original.monthlyRecords || depth >= maxDepth ||
        !globalThis.crypto?.subtle || !safe(prior) || !safe(next)) return full;

    const { monthlyRecords: oldMonths, ...oldFields } = prior;
    const { monthlyRecords: newMonths, ...newFields } = next;
    const reverseV1 = JSON.stringify([
        difference(oldFields, newFields), difference(oldMonths, newMonths),
        await signature(next, prior),
    ]);
    const before = { name: prior.name, floorLevel: prior.floorLevel, monthlyRecords: { reverseV1 } };
    // An import or a large restore can be cheaper as a complete version.
    if (JSON.stringify(before).length + 64 >= JSON.stringify(original).length) return full;
    current.monthlyRecords.depth = depth + 1;
    return { current, before };
}

export async function previousUnit(before, next) {
    const map = before?.monthlyRecords;
    if (!map || !Object.hasOwn(map, 'reverseV1')) return unpackHistory(before);
    if (!next || Object.keys(map).length !== 1 || typeof map.reverseV1 !== 'string') throw new Error('Missing version base.');
    const [fields, months, expected] = JSON.parse(map.reverseV1);
    const { monthlyRecords, ...rest } = next;
    const prior = { ...apply(rest, fields), monthlyRecords: apply(monthlyRecords, months) };
    if (before.name !== prior.name || before.floorLevel !== prior.floorLevel ||
        await signature(next, prior) !== expected) throw new Error('History does not match. Reload this building.');
    return prior;
}
