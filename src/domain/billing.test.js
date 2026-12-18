import test from 'node:test';
import assert from 'node:assert/strict';
import { addPayment, voidPayment, paymentSummary, meterCharge, applyMeters, checkBilling } from './billing.js';
import { billForMonth } from './building.js';

const rent = { rentAmount: 12.31, rentStatus: 'overdue', elecBill: 70, tenantName: 'Test' };
const input = { date: '2024-02-29', method: 'UPI', amount: '2.30', reference: ' Tx ' };
const first = addPayment(rent, input);

test('Invalid stored entries cannot silently replace prior amounts', () => {
    checkBilling(rent);
    checkBilling(first);
    assert.throws(() => checkBilling({ ...first, rentAmount: 1 }));
    assert.throws(() => checkBilling({ ...rent, payments: [null] }));
    const metered = applyMeters(first, { elec: { previous: 2, current: 4, rate: 6 } });
    checkBilling(metered);
    assert.throws(() => checkBilling({ ...metered, elecBill: 16 }));
});

test('Legacy paid and unknown rent need no rewrite', () => {
    assert.equal(paymentSummary({ ...rent, rentStatus: 'paid' }).paid, 12.31);
    assert.equal(paymentSummary({}, 555).due, null);
    assert.equal(paymentSummary({ rentStatus: 'unpaid', rentAmount: 0 }).due, 0);
    assert.throws(() => addPayment({ ...rent, rentStatus: 'paid' }, input), /already paid/);
});

test('Partial, settlement and corrections reconcile to paise and restore overdue', () => {
    assert.equal(paymentSummary(first).due, 10.01);
    assert.equal(paymentSummary(first).status, 'partial');
    const last = addPayment(first, { ...input, amount: '10.01', reference: 'final' });
    assert.equal(last.rentStatus, 'paid');
    assert.equal(paymentSummary(last).due, 0);
    const undone = voidPayment(last, last.payments[1].id);
    assert.deepEqual(undone, first);
    assert.deepEqual(voidPayment(undone, first.payments[0].id), rent);
    assert.throws(() => voidPayment(first, 'wrong'));
});

test('No overpayments, duplicates, malformed amounts, references or dates', () => {
    for (const amount of ['', 0, '-1', '0.011', '1e1', '10.02', NaN]) {
        assert.throws(() => addPayment(first, { ...input, reference: '', amount }));
    }
    for (const date of ['2025-02-29', '2024-13-01', '9999-01-01', '']) assert.throws(() => addPayment(rent, { ...input, date }));
    assert.throws(() => addPayment(first, { ...input, reference: 'tx' }), /Duplicate/);
    const cash = { ...input, method: 'Cash', reference: '' };
    assert.throws(() => addPayment(addPayment(rent, cash), cash), /Duplicate/);
    assert.throws(() => addPayment(rent, { ...input, method: 'other' }));
    assert.throws(() => addPayment(rent, { ...input, reference: 'a'.repeat(61) }));
});

test('Month edits retain balances and independent manual amounts', () => {
    const unit = { monthlyRecords: { '2025-01': first }, tenants: [] };
    const draft = { ...first, rentStatus: 'paid', isCustomRent: true, waterBill: 5, garbageBill: 1 };
    const changed = billForMonth(unit, '2025-01', draft);
    assert.equal(changed.rentStatus, 'overdue');
    assert.equal(changed.waterBill, 5);
    assert.equal(paymentSummary(changed).due, 10.01);
    assert.throws(() => billForMonth(unit, '2025-01', { ...draft, rentAmount: 20 }));
});

test('Meter charges round half up once and reject reverse readings even after replacement', () => {
    const m = { previous: '11.000', current: 11.005, rate: 1 };
    assert.equal(meterCharge(m).charge, 0.01);
    assert.equal(meterCharge({ ...m, current: 11 }).charge, 0);
    assert.equal(meterCharge({ ...m, previous: 0, replacement: true }).charge, 11.01);
    for (const patch of [{ previous: '' }, { current: -1 }, { current: 10, replacement: true },
        { rate: -1 }, { rate: '1.999' }, { current: 11.0001 }, { rate: 100000000, current: 13 }])
        assert.throws(() => meterCharge({ ...m, ...patch }));
    const updated = applyMeters(first, { water: m });
    assert.equal(updated.waterBill, 0.01);
    assert.equal(updated.elecBill, 70);
    assert.equal(applyMeters(updated, {}).meters, undefined);
    assert.equal(first.waterBill, undefined);
});

test('10,000 generated bills settle exactly and calculate both charges', () => {
    for (let i = 1; i <= 10000; i++) {
        const meter = { previous: 0, current: i / 1000, rate: 3.71 };
        const bill = applyMeters({ ...rent, rentAmount: (i + 100) / 100 }, { water: meter, elec: meter });
        const split = addPayment(bill, { ...input, amount: i / 100 });
        assert.equal(paymentSummary(split).due, 1);
        assert.equal(split.waterBill, Math.floor((i * 371 + 500) / 1000) / 100);
        assert.equal(split.elecBill, split.waterBill);
        assert.equal(paymentSummary(addPayment(split, { ...input, amount: 1, reference: 'last' })).due, 0);
    }
});
