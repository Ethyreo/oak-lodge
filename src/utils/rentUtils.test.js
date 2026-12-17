import assert from 'node:assert/strict';
import test from 'node:test';
import { getExpiringRentCycles, monthOverMonthPercent } from './rentUtils.js';

test('a running rent is not treated as expiring', () => {
    const building = {
        floors: [{
            units: [
                { id: 'open', rentCycles: [{ amount: 100, startMonth: '2026-01', endMonth: null }] },
                { id: 'soon', rentCycles: [{ amount: 100, startMonth: '2026-01', endMonth: '2026-10' }] },
                { id: 'past', rentCycles: [{ amount: 100, startMonth: '2025-01', endMonth: '2025-12' }] },
                { id: 'later', rentCycles: [{ amount: 100, startMonth: '2026-01', endMonth: '2026-12' }] },
                { id: 'private', isPrivate: true, rentCycles: [{ amount: 100, startMonth: '2026-01', endMonth: '2026-10' }] },
            ],
        }],
    };

    const expiring = getExpiringRentCycles(building, '2026-10', 1);
    assert.deepEqual(expiring.map((item) => item.unit.id), ['soon']);
});

test('month over month percent needs an earlier rent', () => {
    assert.equal(monthOverMonthPercent(110, 100), 10);
    assert.equal(monthOverMonthPercent(90, 100), -10);
    assert.equal(monthOverMonthPercent(100, 0), null);
    assert.equal(monthOverMonthPercent(0, 0), null);
});
