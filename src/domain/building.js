import { validMoney, applyMeters, paymentSummary } from './billing.js';
export { validMoney };
const MONTH = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;

export function isMonth(value) {
    return typeof value === 'string' && MONTH.test(value);
}

export function cycleCovers(cycle, month) {
    if (!cycle || !isMonth(cycle.startMonth) || !isMonth(month)) return false;
    if (month < cycle.startMonth) return false;
    if (cycle.endMonth == null || cycle.endMonth === '') return true;
    if (!isMonth(cycle.endMonth)) return false;
    return month <= cycle.endMonth;
}

/** The lease cycle in force for a month. A later start date wins. An open end stays in force. */
export function cycleForMonth(cycles, month) {
    if (!Array.isArray(cycles)) return null;
    let best = null;
    for (const cycle of cycles) {
        if (!cycleCovers(cycle, month)) continue;
        if (!best || cycle.startMonth > best.startMonth) best = cycle;
    }
    return best;
}

export function savedRentForMonth(unit, month) {
    const saved = unit?.monthlyRecords?.[month]?.rentAmount;
    if (saved == null || saved === '') return null;
    const amount = Number(saved);
    return Number.isFinite(amount) ? amount : null;
}

/** Saved bill for that month, otherwise the lease cycle covering the month. */
export function rentDueForMonth(unit, month) {
    const saved = savedRentForMonth(unit, month);
    if (saved != null) return saved;
    const cycles = unit?.rentCycles || unit?.rentHistory || [];
    const cycle = cycleForMonth(cycles, month);
    return cycle ? Number(cycle.amount) || 0 : 0;
}

function monthBefore(month) {
    const [year, monthNumber] = month.split('-').map(Number);
    const date = new Date(Date.UTC(year, monthNumber - 2, 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function cleanCycle(cycle) {
    if (!cycle || !isMonth(cycle.startMonth)) return null;
    if (!validMoney(cycle.amount)) return null;
    const amount = Number(cycle.amount);
    if (!Number.isFinite(amount) || amount < 0) return null;
    const endMonth = cycle.endMonth == null || cycle.endMonth === '' ? null : cycle.endMonth;
    if (endMonth != null && !isMonth(endMonth)) return null;
    return { amount, startMonth: cycle.startMonth, endMonth };
}

function cyclesOverlap(earlier, later) {
    if (earlier.endMonth == null) return true;
    return later.startMonth <= earlier.endMonth;
}

/** Stored shape for a unit. Returns null when the field was never saved. */
export function normalizeRentCycles(value) {
    if (!Array.isArray(value)) return null;
    return value
        .map(cleanCycle)
        .filter(Boolean)
        .sort((a, b) => (a.startMonth < b.startMonth ? -1 : 1));
}

/**
 * Add one rent record and keep a single running lease.
 * A blank end month means this record is the one still running.
 * A later running record closes the previous one on the month before it starts.
 */
export function addRentCycle(cycles, record) {
    const next = cleanCycle({
        amount: record?.amount,
        startMonth: record?.startMonth,
        endMonth: record?.endMonth,
    });
    if (!next) throw new Error('Enter a rent amount and a start month.');
    if (next.endMonth != null && next.endMonth < next.startMonth) {
        throw new Error('The end month cannot be before the start month.');
    }

    const list = (normalizeRentCycles(cycles) || []).map((cycle) => ({ ...cycle }));
    if (next.endMonth == null) {
        for (const cycle of list) {
            if (cycle.endMonth != null) continue;
            if (cycle.startMonth >= next.startMonth) {
                throw new Error('A running rent already starts on or after this month.');
            }
            const closed = monthBefore(next.startMonth);
            if (closed < cycle.startMonth) {
                throw new Error('The new running rent starts in the same month as the current one.');
            }
            cycle.endMonth = closed;
        }
    }

    list.push(next);
    list.sort((a, b) => (a.startMonth < b.startMonth ? -1 : 1));
    for (let index = 1; index < list.length; index += 1) {
        if (cyclesOverlap(list[index - 1], list[index])) {
            throw new Error('That record overlaps an existing rent record.');
        }
    }
    const running = list.filter((cycle) => cycle.endMonth == null);
    if (running.length > 1) throw new Error('Only one rent record can be running.');
    return list;
}

function cleanTenant(tenant) {
    if (!tenant || !isMonth(tenant.joinMonth)) return null;
    const name = String(tenant.name || '').trim();
    const phone = String(tenant.phone || '').trim();
    if (!name || name.length > 80) return null;
    if (phone.length > 20 || !/^[0-9+\-() ]*$/.test(phone)) return null;
    const leaveMonth = tenant.leaveMonth == null || tenant.leaveMonth === '' ? null : tenant.leaveMonth;
    if (leaveMonth != null && !isMonth(leaveMonth)) return null;
    if (leaveMonth != null && leaveMonth < tenant.joinMonth) return null;
    const id = String(tenant.id || '').trim();
    if (!id || id.includes('/')) return null;
    return { id, name, phone, joinMonth: tenant.joinMonth, leaveMonth };
}

function nextTenantId(tenants, joinMonth) {
    const used = new Set(tenants.map((tenant) => tenant.id));
    const base = `t-${joinMonth}`;
    if (!used.has(base)) return base;
    let suffix = 2;
    while (used.has(`${base}-${suffix}`)) suffix += 1;
    return `${base}-${suffix}`;
}

/** Stored tenants for a unit. Returns null when the field was never saved. */
export function normalizeTenants(value) {
    if (!Array.isArray(value)) return null;
    return value
        .map(cleanTenant)
        .filter(Boolean)
        .sort((a, b) => (a.joinMonth < b.joinMonth ? -1 : 1));
}

/**
 * Add one tenant stay. A blank move-out month means they still live there.
 * A later current tenant closes the previous stay on the month before.
 */
export function addTenant(tenants, record) {
    const name = String(record?.name || '').trim();
    const phone = String(record?.phone || '').trim();
    if (!name || name.length > 80) throw new Error('Enter the tenant name.');
    if (phone.length > 20 || !/^[0-9+\-() ]*$/.test(phone)) {
        throw new Error('Use a phone number of up to 20 characters.');
    }
    if (!isMonth(record?.joinMonth)) throw new Error('Enter the month the tenant moved in.');
    const leaveMonth = record?.leaveMonth == null || record?.leaveMonth === '' ? null : record.leaveMonth;
    if (leaveMonth != null && !isMonth(leaveMonth)) throw new Error('Enter a valid move-out month.');
    if (leaveMonth != null && leaveMonth < record.joinMonth) {
        throw new Error('The move-out month cannot be before the move-in month.');
    }

    const list = (normalizeTenants(tenants) || []).map((tenant) => ({ ...tenant }));
    if (leaveMonth == null) {
        for (const tenant of list) {
            if (tenant.leaveMonth != null) continue;
            if (tenant.joinMonth >= record.joinMonth) {
                throw new Error('A current tenant already moved in on or after this month.');
            }
            const closed = monthBefore(record.joinMonth);
            if (closed < tenant.joinMonth) {
                throw new Error('The new tenant moves in during the same month as the current tenant.');
            }
            tenant.leaveMonth = closed;
        }
    }

    list.push({
        id: nextTenantId(list, record.joinMonth),
        name,
        phone,
        joinMonth: record.joinMonth,
        leaveMonth,
    });
    return assertStayList(list);
}

function readTenantRecord(record) {
    const name = String(record?.name || '').trim();
    const phone = String(record?.phone || '').trim();
    if (!name || name.length > 80) throw new Error('Enter the tenant name.');
    if (phone.length > 20 || !/^[0-9+\-() ]*$/.test(phone)) {
        throw new Error('Use a phone number of up to 20 characters.');
    }
    if (!isMonth(record?.joinMonth)) throw new Error('Enter the month the tenant moved in.');
    const leaveMonth = record?.leaveMonth == null || record?.leaveMonth === '' ? null : record.leaveMonth;
    if (leaveMonth != null && !isMonth(leaveMonth)) throw new Error('Enter a valid move-out month.');
    if (leaveMonth != null && leaveMonth < record.joinMonth) {
        throw new Error('The move-out month cannot be before the move-in month.');
    }
    return { name, phone, joinMonth: record.joinMonth, leaveMonth };
}

function assertStayList(list) {
    const sorted = [...list].sort((a, b) => (a.joinMonth < b.joinMonth ? -1 : 1));
    for (let index = 1; index < sorted.length; index += 1) {
        const earlier = { startMonth: sorted[index - 1].joinMonth, endMonth: sorted[index - 1].leaveMonth };
        const later = { startMonth: sorted[index].joinMonth, endMonth: sorted[index].leaveMonth };
        if (cyclesOverlap(earlier, later)) throw new Error('That stay overlaps an existing tenant.');
    }
    const current = sorted.filter((tenant) => tenant.leaveMonth == null);
    if (current.length > 1) throw new Error('Only one tenant can be current.');
    return sorted;
}

/**
 * Replace one saved stay. The id stays the same.
 * A blank move-out month means they still live there.
 */
export function replaceTenantStay(tenants, record) {
    const id = String(record?.id || '').trim();
    if (!id || id.includes('/')) throw new Error('That tenant stay was not found.');
    const next = readTenantRecord(record);
    const list = (normalizeTenants(tenants) || []).map((tenant) => ({ ...tenant }));
    const index = list.findIndex((tenant) => tenant.id === id);
    if (index < 0) throw new Error('That tenant stay was not found.');
    list[index] = { id, ...next };
    return assertStayList(list);
}

export function ledgerDocId(unitId, month) {
    const id = String(unitId || '').trim();
    if (!id || id.includes('/') || !isMonth(month)) {
        throw new Error('Ledger id needs a unit id and YYYY-MM month.');
    }
    return `${month}_${id}`;
}

/** Accept the field names already stored in the Ledger collection. */
export function mapLegacyLedgerRow(row) {
    if (!row || !isMonth(row.BillingMonth)) return null;
    const rentAmount = row.RentAmount == null || row.RentAmount === ''
        ? null
        : Number(row.RentAmount);
    return {
        billingMonth: row.BillingMonth,
        rentAmount: Number.isFinite(rentAmount) ? rentAmount : null,
        rentStatus: row.RentStatus || 'unknown',
        electricity: Number(row.Electricity) || 0,
        water: Number(row.Water) || 0,
        garbage: Number(row.Garbage) || 0,
        tenantName: row.TenantName || null,
    };
}

/**
 * Copy each saved month onto the unit. Lease cycles stay as they are.
 * A later row for the same month replaces that month only.
 */
export function mergeLedgerIntoUnit(unit, rows) {
    const monthlyRecords = { ...(unit?.monthlyRecords || {}) };
    for (const row of rows || []) {
        if (!row || !isMonth(row.billingMonth)) continue;
        const previous = monthlyRecords[row.billingMonth] || {};
        monthlyRecords[row.billingMonth] = {
            ...previous,
            rentStatus: row.rentStatus ?? previous.rentStatus ?? 'unknown',
            rentAmount: row.rentAmount == null || !Number.isFinite(Number(row.rentAmount))
                ? previous.rentAmount ?? null
                : Number(row.rentAmount),
            elecBill: Number(row.electricity) || 0,
            waterBill: Number(row.water) || 0,
            garbageBill: Number(row.garbage) || 0,
            tenantName: row.tenantName ?? previous.tenantName ?? null,
        };
    }
    return {
        monthlyRecords,
        rentHistory: unit?.rentHistory || [],
    };
}

/**
 * One building. Floors may have different unit counts.
 * The visual map is a later step. This only records the structure.
 */
export function createBuildingDraft({ name, floors }) {
    const trimmed = String(name || '').trim();
    if (!trimmed || trimmed.length >= 120) {
        throw new Error('Building name must be 1 to 119 characters.');
    }
    if (!Array.isArray(floors) || floors.length < 1 || floors.length > 80) {
        throw new Error('A building needs between 1 and 80 floors.');
    }

    const levels = new Set();
    const normalizedFloors = floors.map((floor, index) => {
        const level = Number(floor.level);
        if (!Number.isInteger(level) || level < -5 || level > 80) {
            throw new Error('Floor levels must be whole numbers from -5 to 80.');
        }
        if (levels.has(level)) throw new Error('Floor levels must be unique.');
        levels.add(level);

        const count = Number(floor.unitCount);
        if (!Number.isInteger(count) || count < 1 || count > 80) {
            throw new Error('Each floor needs 1 to 80 units.');
        }

        const units = Array.from({ length: count }, (_, unitIndex) => {
            const customName = floor.unitNames?.[unitIndex];
            const name = typeof customName === 'string' && customName.trim()
                ? customName.trim()
                : `Unit ${unitIndex + 1}`;
            return {
                id: `${level}-${unitIndex + 1}`,
                name,
                floorLevel: level,
                rentCycles: [],
                monthlyRecords: {},
            };
        });

        const floorName = String(floor.name || `Floor ${level}`).trim() || `Floor ${level}`;
        if (floorName.length > 79) throw new Error('Floor names must be under 80 characters.');
        units.forEach((unit) => {
            if (unit.name.length > 79) throw new Error('Unit names must be under 80 characters.');
        });

        return {
            level,
            name: floorName,
            order: index,
            units,
        };
    });

    const totalUnits = normalizedFloors.reduce((sum, floor) => sum + floor.units.length, 0);
    if (totalUnits > 80) throw new Error('A building can have up to 80 units.');

    return {
        name: trimmed,
        shape: 'stacked',
        floors: normalizedFloors,
    };
}


export function tenantAt(unit, month) {
    return unit.tenants.find(stay => stay.joinMonth <= month && (!stay.leaveMonth || stay.leaveMonth >= month));
}

export function billForMonth(unit, month, draft) {
    if (!isMonth(month)) throw new Error('Select a valid billing month.');
    const prior = unit.monthlyRecords[month];
    const rentAmount = draft.isCustomRent ? draft.rentAmount : cycleForMonth(unit.rentCycles, month)?.amount ?? 0;
    const amounts = { rentAmount, elecBill: draft.elecBill, waterBill: draft.waterBill, garbageBill: draft.garbageBill };
    const result = { ...prior, rentStatus: draft.rentStatus };
    for (const [key, value] of Object.entries(amounts)) {
        if (!validMoney(value)) throw new Error(unit.name + ' needs amounts from 0 to 100,000,000 with up to two decimal places.');
        result[key] = Number(value);
    }
    result.tenantName = prior?.tenantName || tenantAt(unit, month)?.name || '';
    if (prior?.payments?.length) {
        if (Number(prior.rentAmount) !== result.rentAmount) throw new Error('Void payments before changing billed rent.');
        const { status } = paymentSummary(prior);
        result.rentStatus = status === 'paid' ? 'paid' : prior.paymentBaseStatus || 'unpaid';
    }
    return applyMeters(result, draft.meters ?? prior?.meters);
}

export function csvCell(value) {
    const text = String(value ?? '');
    const prefix = /^\s*[=+@-]/.test(text) ? "'" : '';
    return '"' + prefix + text.replaceAll('"', '""') + '"';
}
