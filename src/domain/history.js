// Encode only the JSON billing map, never timestamps or other Firestore types.
// The reserved key also makes earlier clients reject a packed restore as an invalid month.
async function transform(bytes, stream) {
    const out = new Blob([bytes]).stream().pipeThrough(stream);
    return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function packHistory(before) {
    if (!before?.monthlyRecords || !globalThis.CompressionStream || !globalThis.DecompressionStream) return before;
    const safe = value => value == null || ['string','number','boolean'].includes(typeof value)
        || ((Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype)
            && Object.values(value).every(safe));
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
    if (Object.keys(map).length !== 1 || typeof map.gzipV1 !== 'string') throw new Error('Invalid version.');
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
