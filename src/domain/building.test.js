import assert from 'node:assert/strict';
import test from 'node:test';
import {
    addRentCycle,
    addTenant,
    replaceTenantStay,
    createBuildingDraft,
    cycleForMonth,
    ledgerDocId,
    mapLegacyLedgerRow,
    mergeLedgerIntoUnit,
    normalizeRentCycles,
    rentDueForMonth,
} from './building.js';

const openLease = { amount: 8000, startMonth: '2026-01', endMonth: null };
const raisedLease = { amount: 9000, startMonth: '2026-06', endMonth: null };

test('an open lease stays in force after its start month', () => {
    assert.equal(cycleForMonth([openLease], '2026-10')?.amount, 8000);
});

test('a later lease replaces an older open lease', () => {
    assert.equal(cycleForMonth([openLease, raisedLease], '2026-06')?.amount, 9000);
    assert.equal(cycleForMonth([openLease, raisedLease], '2026-05')?.amount, 8000);
});

test('a closed lease does not cover months after it ends', () => {
    const closed = { amount: 5000, startMonth: '2026-01', endMonth: '2026-03' };
    assert.equal(cycleForMonth([closed], '2026-04'), null);
});

test('saved rent for a month wins over the lease', () => {
    const unit = {
        rentHistory: [openLease],
        monthlyRecords: { '2026-02': { rentAmount: 7500, elecBill: 400 } },
    };
    assert.equal(rentDueForMonth(unit, '2026-02'), 7500);
    assert.equal(rentDueForMonth(unit, '2026-03'), 8000);
});

test('a saved rent of zero is kept', () => {
    const unit = {
        rentHistory: [openLease],
        monthlyRecords: { '2026-04': { rentAmount: 0 } },
    };
    assert.equal(rentDueForMonth(unit, '2026-04'), 0);
});

test('ledger rows map onto their own month and leave the lease alone', () => {
    const unit = {
        rentHistory: [openLease, raisedLease],
        monthlyRecords: {},
    };
    const rows = [
        mapLegacyLedgerRow({
            BillingMonth: '2026-01',
            RentAmount: 8000,
            RentStatus: 'paid',
            Electricity: 100,
            Water: 20,
            Garbage: 5,
            TenantName: 'A',
        }),
        mapLegacyLedgerRow({
            BillingMonth: '2026-02',
            RentAmount: 8100,
            RentStatus: 'unpaid',
            Electricity: 140,
            Water: 0,
            Garbage: 5,
            TenantName: 'A',
        }),
    ];
    const merged = mergeLedgerIntoUnit(unit, rows);

    assert.deepEqual(merged.rentHistory, [openLease, raisedLease]);
    assert.equal(merged.monthlyRecords['2026-01'].elecBill, 100);
    assert.equal(merged.monthlyRecords['2026-01'].rentAmount, 8000);
    assert.equal(merged.monthlyRecords['2026-02'].waterBill, 0);
    assert.equal(merged.monthlyRecords['2026-02'].elecBill, 140);
    assert.equal(merged.monthlyRecords['2026-01'].rentStatus, 'paid');
});

test('a second row for the same month replaces that month only', () => {
    const merged = mergeLedgerIntoUnit({ rentHistory: [openLease], monthlyRecords: {} }, [
        { billingMonth: '2026-03', rentAmount: 1, rentStatus: 'unpaid', electricity: 10, water: 1, garbage: 1 },
        { billingMonth: '2026-03', rentAmount: 2, rentStatus: 'paid', electricity: 11, water: 2, garbage: 3 },
    ]);
    assert.equal(merged.monthlyRecords['2026-03'].rentAmount, 2);
    assert.equal(merged.monthlyRecords['2026-03'].elecBill, 11);
    assert.equal(Object.keys(merged.monthlyRecords).length, 1);
});

test('floors can have different unit counts', () => {
    const building = createBuildingDraft({
        name: 'Hill House',
        floors: [
            { level: 0, name: 'Ground', unitCount: 2 },
            { level: 1, name: 'First', unitCount: 4, unitNames: ['Corner'] },
        ],
    });
    assert.equal(building.floors[0].units.length, 2);
    assert.equal(building.floors[1].units.length, 4);
    assert.equal(building.floors[1].units[0].name, 'Corner');
    assert.equal(building.floors[1].units[0].id, '1-1');
    assert.deepEqual(building.floors[0].units[0].rentCycles, []);
});

test('a building stops at 80 units so one account cannot fill the project', () => {
    assert.throws(
        () => createBuildingDraft({
            name: 'Too big',
            floors: [{ level: 0, unitCount: 81 }],
        }),
        /80 units/,
    );
    assert.throws(
        () => createBuildingDraft({
            name: 'Too high',
            floors: [{ level: 81, unitCount: 1 }],
        }),
        /Floor levels/,
    );
});

test('a past rent record stays saved and the current lease keeps running', () => {
    const running = [{ amount: 8000, startMonth: '2026-01', endMonth: null }];
    const saved = addRentCycle(running, {
        amount: 7000,
        startMonth: '2025-01',
        endMonth: '2025-12',
    });
    assert.equal(saved.length, 2);
    assert.equal(saved[0].amount, 7000);
    assert.equal(saved[1].endMonth, null);
    assert.equal(cycleForMonth(saved, '2025-06').amount, 7000);
    assert.equal(cycleForMonth(saved, '2026-10').amount, 8000);
    assert.deepEqual(normalizeRentCycles(saved), saved);
});

test('a new running rent closes the previous one and then stays in force', () => {
    const saved = addRentCycle(
        [{ amount: 8000, startMonth: '2026-01', endMonth: null }],
        { amount: 9000, startMonth: '2026-07', endMonth: null },
    );
    assert.deepEqual(saved, [
        { amount: 8000, startMonth: '2026-01', endMonth: '2026-06' },
        { amount: 9000, startMonth: '2026-07', endMonth: null },
    ]);
    assert.equal(rentDueForMonth({ rentHistory: saved, monthlyRecords: {} }, '2026-06'), 8000);
    assert.equal(rentDueForMonth({ rentHistory: saved, monthlyRecords: {} }, '2026-08'), 9000);
});

test('an overlapping rent record is rejected and the saved list is unchanged', () => {
    const running = [{ amount: 8000, startMonth: '2026-01', endMonth: null }];
    assert.throws(
        () => addRentCycle(running, { amount: 1000, startMonth: '2026-03', endMonth: '2026-04' }),
        /overlaps/,
    );
    assert.equal(running[0].endMonth, null);
});

test('ledger document ids stay tied to the month and unit', () => {
    assert.equal(ledgerDocId('301', '2026-02'), '2026-02_301');
    assert.throws(() => ledgerDocId('3/1', '2026-02'));
});

test('a later current tenant closes the previous stay and keeps the past one', () => {
    const withPast = addTenant([], {
        name: 'Earlier',
        phone: '',
        joinMonth: '2024-01',
        leaveMonth: '2024-12',
    });
    const withCurrent = addTenant(withPast, {
        name: 'Middle',
        phone: '5550101',
        joinMonth: '2025-01',
        leaveMonth: '',
    });
    const raised = addTenant(withCurrent, {
        name: 'Latest',
        joinMonth: '2026-03',
        leaveMonth: '',
    });

    assert.equal(raised[0].leaveMonth, '2024-12');
    assert.equal(raised[1].leaveMonth, '2026-02');
    assert.equal(raised[2].name, 'Latest');
    assert.equal(raised[2].leaveMonth, null);
    assert.equal(raised[1].phone, '5550101');
});

test('an overlapping tenant stay is rejected and the original list stays unchanged', () => {
    const original = addTenant([], {
        name: 'Current',
        joinMonth: '2026-01',
        leaveMonth: '',
    });
    assert.throws(
        () => addTenant(original, { name: 'Overlap', joinMonth: '2025-06', leaveMonth: '2026-06' }),
        /overlaps/,
    );
    assert.equal(original[0].leaveMonth, null);
});

test('editing a tenant stay keeps the same id and rejects an overlap', () => {
    const original = addTenant([], {
        name: 'Current',
        phone: '5550102',
        joinMonth: '2026-01',
        leaveMonth: '',
    });
    const renamed = replaceTenantStay(original, {
        id: original[0].id,
        name: 'Renamed',
        phone: '5550102',
        joinMonth: '2026-01',
        leaveMonth: '',
    });
    assert.equal(renamed[0].id, original[0].id);
    assert.equal(renamed[0].name, 'Renamed');
    assert.equal(original[0].name, 'Current');

    const withPast = addTenant(renamed, {
        name: 'Earlier',
        joinMonth: '2025-01',
        leaveMonth: '2025-12',
    });
    assert.throws(
        () => replaceTenantStay(withPast, {
            id: renamed[0].id,
            name: 'Renamed',
            joinMonth: '2025-06',
            leaveMonth: '',
        }),
        /overlaps/,
    );
    assert.equal(withPast.find((stay) => stay.id === renamed[0].id).joinMonth, '2026-01');
});

import { billForMonth, tenantAt, csvCell, validMoney, isMonth } from './building.js';

test('a paid zero stays with the billed tenant after a handover', () => {
    const unit = { name: 'Test', rentCycles: [], monthlyRecords: {}, tenants: [
        { name: 'First', joinMonth: '2025-08', leaveMonth: '2025-09' },
        { name: 'Next', joinMonth: '2025-10', leaveMonth: null },
    ] };
    assert.equal(tenantAt(unit, '2025-07'), undefined);
    const draft = { rentStatus: 'paid', isCustomRent: true, rentAmount: '0', elecBill: 0, waterBill: 4, garbageBill: 2 };
    unit.monthlyRecords['2025-09'] = billForMonth(unit, '2025-09', draft);
    unit.tenants = [];
    const edited = billForMonth(unit, '2025-09', { ...draft, waterBill: 7 });
    assert.equal(edited.tenantName, 'First');
    assert.equal(edited.rentAmount, 0);
    assert.equal(edited.waterBill, 7);
});

test('invalid amounts and calendar months cannot become silent zero bills', () => {
    for (const amount of ['', -1, Infinity, '1.005', '100000001', null]) assert.equal(validMoney(amount), false);
    for (const month of ['', '2025-13', '2025-00']) assert.equal(isMonth(month), false);
});

test('spreadsheet export retains zeros and quotes and escapes formulas', () => {
    assert.equal(csvCell(0), '"0"');
    assert.equal(csvCell('a"b'), '"a""b"');
    assert.equal(csvCell('=1+1')[1], "'");
});
