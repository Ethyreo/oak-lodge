import {
    collection,
    doc,
    getDocsFromServer,
    getDocFromServer,
    orderBy, limit, startAfter,
    query,
    serverTimestamp,
    runTransaction,
    where,
    writeBatch,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { checkBilling } from '../domain/billing';
import { packHistory, unpackHistory } from '../domain/history';
import { limitPerYear } from '../domain/operations';
import { createBuildingDraft, normalizeRentCycles, normalizeTenants, isMonth, validMoney } from '../domain/building';
import { getCurrentBillingMonth } from '../utils/dateUtils';

const RENT_STATUS = new Set(['paid', 'unpaid', 'overdue', 'unknown']);

function money(value) {
    if (value == null) return 0;
    if (!validMoney(value)) throw new Error('Invalid bill amount. Check the saved values.');
    return Number(value);
}

function cleanRecords(value) {
    if (value == null) return {};
    if (typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid billing history.');
    const records = {};
    Object.entries(value).forEach(([month, record]) => {
        if (!isMonth(month) || !record || typeof record !== 'object' || Array.isArray(record)) throw new Error('Invalid monthly record.');
        const next = {
            ...record,
            tenantName: String(record.tenantName || ''),
            rentStatus: RENT_STATUS.has(record.rentStatus) ? record.rentStatus : 'unknown',
            elecBill: money(record.elecBill),
            waterBill: money(record.waterBill),
            garbageBill: money(record.garbageBill),
        };
        if (record.rentAmount != null && record.rentAmount !== '') {
            next.rentAmount = money(record.rentAmount);
        }
        checkBilling(next);
        records[month] = next;
    });
    if (Object.keys(records).length > 240) {
        throw new Error('Too many months are saved on one unit.');
    }
    return records;
}

function boundedText(value, limit, label) {
    const text = String(value ?? '');
    if (text.length >= limit) throw new Error(`${label} must be under ${limit} characters.`);
    return text;
}

function tenantHistoryFromStays(tenants) {
    const month = getCurrentBillingMonth();
    return tenants.map((tenant) => ({
        name: tenant.name,
        phone: tenant.phone || '',
        joinDate: tenant.joinMonth ? `${tenant.joinMonth}-01` : '',
        leaveDate: !tenant.leaveMonth || tenant.leaveMonth >= month ? null : `${tenant.leaveMonth}-01`,
    }));
}

export function presentUnit(id, data = {}) {
    const rentCycles = normalizeRentCycles(data.rentCycles) || [];
    const tenants = normalizeTenants(data.tenants) || [];
    if (tenants.length !== (data.tenants ?? []).length || rentCycles.length !== (data.rentCycles ?? []).length) {
        throw new Error('Invalid tenant or rent history. The original data was left intact.');
    }
    return {
        id,
        name: data.name || 'Unit',
        floorLevel: data.floorLevel,
        floorName: data.floorName || `Floor ${data.floorLevel}`,
        type: data.type || 'Residence',
        contact: data.contact || '',
        elecUnit: data.elecUnit || '',
        waterConn: data.waterConn || '',
        garbageId: data.garbageId || '',
        isPrivate: Boolean(data.isPrivate),
        rentCycles,
        rentHistory: rentCycles,
        tenants,
        tenantHistory: tenantHistoryFromStays(tenants),
        monthlyRecords: cleanRecords(data.monthlyRecords),
    };
}

function unitFromDoc(snapshot) {
    const original = snapshot.data();
    return { ...presentUnit(snapshot.id, original), original };
}

export const MAX_BUILDINGS = 3;

export async function listOwnedBuildings(uid) {
    const owned = query(collection(db, 'buildings'), where('ownerId', '==', uid));
    const buildings = await getDocsFromServer(owned);
    return buildings.docs.map(item => ({
        id: item.id, name: item.data().name || 'Unnamed building', unitIds: item.data().unitIds,
    }));
}

export async function loadBuildingUnits({ id, name, unitIds: expected }) {
    const unitsSnap = await getDocsFromServer(collection(db, 'buildings', id, 'units'));
    const ids = new Set(unitsSnap.docs.map(item => item.id));
    if (!ids.size || (expected && (expected.length !== ids.size || expected.some(id => !ids.has(id))))) {
        throw new Error('Incomplete building. Check the unit list before editing.');
    }
    return {
        id, name,
        units: unitsSnap.docs.map(unitFromDoc),
    };
}

export async function loadOwnedBuilding(uid, buildingId) {
    const list = await listOwnedBuildings(uid);
    if (!list.length && !buildingId) return null;
    const selected = buildingId ? list.find(b => b.id === buildingId) : list.length === 1 && list[0];
    if (!selected) throw new Error('Select a building from your account.');
    return loadBuildingUnits(selected);
}

export async function createOwnedBuilding(uid, input, existing = []) {
    const draft = createBuildingDraft(input);
    if (existing.length >= MAX_BUILDINGS) throw new Error('Your account already has three buildings.');
    if (existing.some(b => b.name.trim().toLowerCase() === draft.name.toLowerCase())) {
        throw new Error('Choose a different building name so you can tell them apart.');
    }
    // Keep legacy IDs in place. Occupied slots reject the entire batch because
    // createdAt and unitIds are immutable, including races with another tab.
    const id = existing.length ? ['~2~' + uid, '~3~' + uid].find(key => !existing.some(b => b.id === key)) : uid;
    if (!id) throw new Error('No building slot available. Reload your account.');
    const buildingRef = doc(db, 'buildings', id);
    const units = draft.floors.flatMap((floor) => floor.units.map((unit) => presentUnit(unit.id, {
        name: unit.name,
        floorLevel: unit.floorLevel,
        floorName: floor.name,
        rentCycles: [],
        tenants: [],
    })));
    const batch = writeBatch(db);
    batch.set(buildingRef, {
        ownerId: uid,
        name: draft.name,
        shape: 'stacked',
        createdAt: serverTimestamp(),
        unitIds: units.map((unit) => unit.id),
    });

    units.forEach(unit => {
        unit.original = unitPayload(unit);
        batch.set(doc(buildingRef, 'units', unit.id), unit.original);
    });
    try {
        await batch.commit();
    } catch (error) {
        // A lost acknowledgement can cause the SDK to repeat a successful
        // creation. Never replay it ourselves. Only accept the exact empty
        // building we requested, read back through this owner's permissions.
        if (['permission-denied','unavailable','deadline-exceeded'].includes(error.code)) {
            const summaries = await listOwnedBuildings(uid).catch(() => []);
            const match = summaries.find(b => b.id === id && b.name === draft.name && b.unitIds?.length === units.length);
            if (match) {
                const found = await loadBuildingUnits(match).catch(() => null);
                if (found && units.every(u => sameData(u.original, found.units.find(v => v.id === u.id)?.original))) {
                    return found;
                }
            }
        }
        if (error.code !== 'permission-denied') throw error;
        throw new Error('Building could not be created. Check verification and reload to see changes from other tabs.');
    }

    return { id: buildingRef.id, name: draft.name, units };
}

function unitPayload(unit) {
    const floorLevel = Number(unit.floorLevel);
    if (!Number.isInteger(floorLevel) || floorLevel < -5 || floorLevel > 80) {
        throw new Error('Floor levels must be whole numbers from -5 to 80.');
    }
    if (!Array.isArray(unit.rentCycles) || unit.rentCycles.length > 240) {
        throw new Error('Too many rent records are saved on one unit.');
    }
    if (!Array.isArray(unit.tenants) || unit.tenants.length > 80) {
        throw new Error('Too many tenant stays are saved on one unit.');
    }
    return {
        floorLevel,
        floorName: boundedText(unit.floorName, 80, 'Floor name'),
        name: boundedText(unit.name, 80, 'Unit name'),
        type: boundedText(unit.type, 80, 'Unit type'),
        contact: boundedText(unit.contact, 80, 'Contact'),
        elecUnit: boundedText(unit.elecUnit, 80, 'Electricity meter'),
        waterConn: boundedText(unit.waterConn, 80, 'Water connection'),
        garbageId: boundedText(unit.garbageId, 80, 'Garbage id'),
        isPrivate: Boolean(unit.isPrivate),
        rentCycles: unit.rentCycles,
        tenants: unit.tenants,
        monthlyRecords: unit.monthlyRecords,
    };
}

// Compare the actual documents read by the editor, including older records without a revision.
function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

function sameData(a, b) {
    return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

export async function historyPage(buildingId, unitId, cursor) {
    const parts = [orderBy('savedAt', 'desc')];
    if (cursor) parts.push(startAfter(cursor));
    const page = await getDocsFromServer(query(collection(db, 'buildings', buildingId, 'units', unitId, 'history'), ...parts, limit(3)));
    return {
        rows: await Promise.all(page.docs.map(async item => ({
            id: item.id,
            when: item.data().savedAt.toDate().toLocaleString(),
            unit: presentUnit(unitId, await unpackHistory(item.data().before)),
        }))),
        cursor: page.size === 3 ? page.docs.at(-1) : null,
    };
}

export async function saveUnit(buildingId, unit) {
    const [saved] = await saveUnits(buildingId, [unit]);
    return saved;
}

export async function saveUnits(buildingId, units) {
    const changes = await Promise.all(units.map(async unit => {
        const ref = doc(db, 'buildings', buildingId, 'units', unit.id);
        const saved = presentUnit(unit.id, unit);
        const payload = unitPayload(saved);
        return { ref, saved, payload, original: unit.original, before: await packHistory(unit.original) };
    }));
    // An owner-visible version and its replacement commit together, including bulk edits.
    await runTransaction(db, async transaction => {
        const snapshots = await Promise.all(changes.map(change => transaction.get(change.ref)));
        snapshots.forEach((snapshot, index) => {
            if (!snapshot.exists() || !sameData(snapshot.data(), changes[index].original)) {
                throw new Error('A unit changed since you opened this page. Reload before saving again.');
            }
        });
        changes.forEach(({ ref, payload, original, before }) => {
            if (sameData(payload, original)) return;
            transaction.set(doc(collection(ref, 'history')), {
                before, savedAt: serverTimestamp(),
            });
            transaction.set(ref, payload);
        });
    });
    return changes.map(({ saved, payload }) => ({ ...saved, original: payload }));
}

function logRef(buildingId, year) {
    if (!/^[1-9]\d{3}$/.test(year)) throw new Error('Choose a valid year.');
    return doc(db, 'buildings', buildingId, 'operations', year);
}

export async function readLog(buildingId, year) {
    return (await getDocFromServer(logRef(buildingId, year))).data()?.events ?? [];
}

export async function appendEntry(buildingId, year, events, entry) {
    if (events.length >= limitPerYear) throw new Error('This year is full.');
    // Rules require the existing list plus exactly one new entry. Concurrent
    // writers cannot truncate, replace or reorder it. No pre-write read.
    const next = [...events, entry];
    const batch = writeBatch(db);
    batch.set(logRef(buildingId, year), { events: next });
    try {
        await batch.commit();
    } catch (err) {
        if (['permission-denied','unavailable','deadline-exceeded'].includes(err.code)) {
            const fresh = await readLog(buildingId,year).catch(() => null);
            if (sameData(fresh, next)) return fresh;
        }
        if (err.code === 'permission-denied') throw new Error('Save rejected. Refresh the log and review changes before trying again.');
        throw err;
    }
    return next;
}
