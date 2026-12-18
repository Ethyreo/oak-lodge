import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeChange, previousUnit, unpackHistory } from './history.js';

const base = { name: 'Upper', floorLevel: 1, tenants: [], contact: '', monthlyRecords: {} };
const bill = i => ({ tenantName: 'सीमा', rentAmount: i + 100.01, payments: [{ id: crypto.randomUUID(), amount: i + 0.01 }] });
const prior = { ...base, monthlyRecords: Object.fromEntries(Array.from({ length: 12 }, (_, i) =>
    ['2025-' + String(i + 1).padStart(2, '0'), bill(i)])) };

test('Plain, packed and reverse versions recover every edit, with a bounded checkpoint interval', async () => {
    const states = [base], history = [];
    let raw = base;
    for (let i = 0; i < 60; i++) {
        const next = { ...prior, name: 'Unit ' + i, contact: i % 2 ? '555' : '',
            monthlyRecords: { ...prior.monthlyRecords, '2026-01': bill(i) } };
        if (i % 2) delete next.monthlyRecords['2025-04'];
        if (i % 3) delete next.contact;
        const { current, before } = await encodeChange(raw, next);
        assert.deepEqual(await unpackHistory(current), next);
        assert.equal(await encodeChange(current, structuredClone(next)), null);
        assert.ok(current.monthlyRecords.gzipV1);
        assert.equal(Boolean(before.monthlyRecords.reverseV1), i % 24 !== 0);
        states.push(next);
        history.push(before);
        raw = current;
    }
    let decoded = await unpackHistory(raw);
    states.pop();
    for (const version of history.reverse()) {
        decoded = await previousUnit(version, decoded);
        assert.deepEqual(decoded, states.pop());
    }
    assert.deepEqual(await previousUnit(prior), prior);
});

test('Missing or modified steps cannot silently reconstruct the wrong ledger', async () => {
    const next = { ...prior, contact: 'new' };
    const { before } = await encodeChange(prior, next);
    assert.ok(before.monthlyRecords.reverseV1);
    await assert.rejects(previousUnit(before));
    await assert.rejects(previousUnit(before, { ...next, contact: 'stale' }));
    await assert.rejects(previousUnit({ ...before, name: 'changed' }, next));
    const damage = structuredClone(before);
    damage.monthlyRecords.reverseV1 = damage.monthlyRecords.reverseV1.replace('contact', 'fake');
    await assert.rejects(previousUnit(damage, next));
    const { current } = await encodeChange(prior, next);
    current.monthlyRecords.depth = 100;
    await assert.rejects(unpackHistory(current));
});

test('Small units and complete restores remain reversible without a patch', async () => {
    const { current, before } = await encodeChange(prior, base);
    assert.deepEqual(current, base);
    assert.deepEqual(await previousUnit(before), prior);
    const small = await encodeChange(base, { ...base, floorLevel: 0 });
    assert.deepEqual(small.before, base);
});
