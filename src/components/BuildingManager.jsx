import { paymentSummary } from '../domain/billing';
import { VerifyEmail } from './AccountTools';
import { Building2, Plus } from 'lucide-react';
import Directory from './Directory';
import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { rentDueForMonth, tenantAt } from '../domain/building';
import { getCurrentBillingMonth } from '../utils/dateUtils';
import { FilterProvider, useFilters } from '../context/FilterContext';
import { createOwnedBuilding, listOwnedBuildings, loadBuildingUnits, MAX_BUILDINGS, saveUnits } from '../services/buildingStore';
import BuildingVisualMap from './BuildingVisualMap';
import Dashboard from './Dashboard';
import FilterBar from './FilterBar';
import LedgerTable from './LedgerTable';
import OwnedBulkUpdate from './OwnedBulkUpdate';
import OwnedUnitSheet from './OwnedUnitSheet';
import RentAlert from './RentAlert';
import Operations from './Operations';

const emptyFloor = (level) => ({
    level: String(level),
    name: level === 0 ? 'Ground' : `Floor ${level}`,
    unitCount: '1',
});

function groupFloors(units) {
    const groups = new Map();
    units.forEach((unit) => {
        const key = unit.floorLevel;
        if (!groups.has(key)) {
            groups.set(key, { level: key, name: unit.floorName, units: [] });
        }
        groups.get(key).units.push(unit);
    });
    return [...groups.values()].sort((a, b) => b.level - a.level);
}


function ledgerRows(units, month) {
    return units.filter((unit) => !unit.isPrivate).flatMap((unit) => {
        const months = new Set(Object.keys(unit.monthlyRecords || {}));
        months.add(month);
        return [...months].map((billingMonth) => {
            const record = unit.monthlyRecords?.[billingMonth] || {};
            const rent = rentDueForMonth(unit, billingMonth);
            const balance = paymentSummary(record, rent);
            return {
                balance, meters: record.meters, overdue: record.rentStatus === 'overdue',
                BillingMonth: billingMonth,
                hasTenant: Boolean(record.tenantName || tenantAt(unit, billingMonth)),
                hasSavedAmount: record.rentAmount != null,
                UnitID: unit.id,
                UnitName: unit.name,
                TenantName: record.tenantName || tenantAt(unit, billingMonth)?.name || 'Vacant',
                RentStatus: balance.status,
                RentAmount: rent,
                Electricity: Number(record.elecBill) || 0,
                Water: Number(record.waterBill) || 0,
                Garbage: Number(record.garbageBill) || 0,
            };
        });
    });
}

function OwnedBuilding({ building, updateTrigger, onPersist, onPersistUnits, navigation, saving }) {
    const { filters } = useFilters();
    const [paymentMonth, setPaymentMonth] = useState(null);
    const [selectedUnitId, setSelectedUnitId] = useState(null);
    const [panel, setPanel] = useState('home');
    const month = getCurrentBillingMonth();
    const floorGroups = useMemo(() => groupFloors(building.units), [building.units]);
    const view = useMemo(() => ({ floors: floorGroups, name: building.name }), [floorGroups, building.name]);
    const rows = useMemo(() => ledgerRows(building.units, month), [building.units, month]);
    const selectedUnit = building.units.find((unit) => unit.id === selectedUnitId) || null;

    return (
        <div>
            {navigation(Boolean(selectedUnit) || panel === 'bulk' || panel === 'operations' || saving)}
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight break-words">{building.name}</h2>
            <p className="text-xs text-slate-500 font-medium mt-1 mb-4">{building.units.length} {building.units.length === 1 ? 'unit' : 'units'}</p>
            {panel === 'home' && <>
            <RentAlert
                building={view}
                updateTrigger={updateTrigger}
                onSelectUnit={(unit) => {
                    setPanel('home');
                    setSelectedUnitId(unit.id);
                }}
            />
            <BuildingVisualMap
                floors={floorGroups}
                filters={filters}
                onSelectUnit={(unit) => {
                    setPanel('home');
                    setSelectedUnitId(unit.id);
                }}
            />
            </>}
            {panel !== 'operations' && <div className="flex flex-wrap gap-2 justify-end mb-4">
                {panel === 'home' && <button onClick={() => setPanel('operations')} className="bg-teal-800 text-white font-bold px-4 py-2 rounded-xl">Maintenance &amp; expenses</button>}
                {panel === 'home' && <button onClick={() => setPanel('directory')} className="bg-white font-semibold px-4 py-2 rounded-xl border border-slate-200">Tenant directory</button>}
                <button
                    type="button" disabled={saving}
                    onClick={() => {
                        setSelectedUnitId(null);
                        setPanel(panel !== 'home' ? 'home' : 'bulk');
                    }}
                    className="bg-slate-900 text-white font-bold py-2.5 px-6 rounded-xl shadow-md hover:bg-slate-800 transition-colors"
                >
                    {panel !== 'home' ? 'Back to dashboard' : 'Bulk update'}
                </button>
            </div>}
            {panel === 'operations' ? <Operations building={building} onExit={() => setPanel('home')}/> :
            panel === 'directory' ? <Directory units={building.units} onSelect={setSelectedUnitId} /> : panel === 'bulk' ? (
                <OwnedBulkUpdate
                    buildingName={building.name}
                    units={building.units}
                    revision={updateTrigger}
                    onSave={onPersistUnits}
                />
            ) : (
                <>
                    <FilterBar building={view} />
                    <Dashboard building={view} />
                    <LedgerTable onBilling={row => {
                        setPaymentMonth(row.BillingMonth);
                        setSelectedUnitId(row.UnitID);
                    }} ledgerData={rows} documentTitle={building.name} />
                </>
            )}
            <AnimatePresence>
                {selectedUnit && (
                    <OwnedUnitSheet
                        key={selectedUnit.id}
                        buildingId={building.id} buildingName={building.name} revision={updateTrigger}
                        unit={selectedUnit}
                        initialMonth={paymentMonth}
                        onClose={() => { setPaymentMonth(null); setSelectedUnitId(null); }}
                        onPersist={onPersist}
                    />
                )}
            </AnimatePresence>
        </div>
    );
}

function BuildingForm({ uid, list, onCreated, onCancel }) {
    const [name, setName] = useState('');
    const [floors, setFloors] = useState([emptyFloor(0), emptyFloor(1)]);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);

    const updateFloor = (index, field, value) => {
        setFloors((current) => current.map((floor, floorIndex) => (
            floorIndex === index ? { ...floor, [field]: value } : floor
        )));
    };

    const createBuilding = async (event) => {
        event.preventDefault();
        setMessage('');
        setBusy(true);
        try {
            const created = await createOwnedBuilding(uid, {
                name,
                floors: floors.map((floor) => ({
                    level: Number(floor.level),
                    name: floor.name,
                    unitCount: Number(floor.unitCount),
                })),
            }, list);
            onCreated(created);
        } catch (err) {
            setMessage(err.message || 'The building could not be saved.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <form onSubmit={createBuilding} className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 shadow-sm">
            <h2 className="text-2xl font-bold text-slate-900">{list.length ? 'Add a building' : 'Create your building'}</h2>
            <p className="text-sm text-slate-500 mt-2">Up to 80 units per building. Check your floor layout before saving. It cannot be changed later.</p>
            <fieldset disabled={busy} className="min-w-0">
            <label className="block mt-6 text-sm font-semibold text-slate-700">
                Building name
                <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    className="mt-2 w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-slate-400"
                    placeholder="Hill House"
                />
            </label>
            <div className="mt-6 space-y-3">
                {floors.map((floor, index) => (
                    <div key={index} className="grid grid-cols-1 sm:grid-cols-[1fr_8rem_8rem_auto] gap-2 items-end">
                        <label className="text-sm font-semibold text-slate-700">
                            Floor name
                            <input
                                value={floor.name}
                                onChange={(event) => updateFloor(index, 'name', event.target.value)}
                                className="mt-2 w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm"
                            />
                        </label>
                        <label className="text-sm font-semibold text-slate-700">
                            Level
                            <input
                                type="number"
                                min="-5"
                                max="80"
                                required value={floor.level}
                                onChange={(event) => updateFloor(index, 'level', event.target.value)}
                                className="mt-2 w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm"
                            />
                        </label>
                        <label className="text-sm font-semibold text-slate-700">
                            Units
                            <input
                                type="number"
                                min="1"
                                max="80"
                                value={floor.unitCount}
                                onChange={(event) => updateFloor(index, 'unitCount', event.target.value)}
                                className="mt-2 w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm"
                            />
                        </label>
                        <button
                            type="button"
                            onClick={() => setFloors((current) => current.filter((_, floorIndex) => floorIndex !== index))}
                            disabled={floors.length === 1}
                            className="text-sm font-semibold text-slate-500 disabled:opacity-40 pb-2"
                        >
                            Remove
                        </button>
                    </div>
                ))}
            </div>
            <div className="flex flex-col sm:flex-row gap-3 mt-6">
                <button
                    type="button"
                    onClick={() => {
                        const nextLevel = floors.reduce((highest, floor) => Math.max(highest, Number(floor.level) || 0), 0) + 1;
                        setFloors((current) => [...current, emptyFloor(nextLevel)]);
                    }}
                    className="border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-slate-700"
                >
                    Add floor
                </button>
                <button type="submit" disabled={busy} className="bg-slate-900 text-white rounded-xl px-4 py-3 text-sm font-bold disabled:opacity-60">
                    {busy ? 'Saving...' : 'Save building'}
                </button>
            </div>
            {list.length > 0 && <button type="button" onClick={onCancel} className="mt-5 text-sm font-semibold text-slate-600">Cancel</button>}
            </fieldset>
            {message && <p role="alert" className="text-sm text-rose-600 mt-4">{message}</p>}
        </form>
    );

}

function selectedInTab(uid, list) {
    try {
        const id = sessionStorage.getItem('oak-building:' + uid);
        if (list.some(b => b.id === id)) return id;
    } catch { /* The picker works without browser storage. */ }
    return list.length === 1 ? list[0].id : null;
}

function remember(uid, id) {
    try { sessionStorage.setItem('oak-building:' + uid, id); }
    catch { /* No document data is needed in storage. */ }
}

function Workspace({ summary, navigation, created }) {
    const [building, setBuilding] = useState(created);
    const [saving, setSaving] = useState(false);
    const [revision, setRevision] = useState(0);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (created) return;
        let active = true;
        loadBuildingUnits(summary).then(result => {
            if (active) setBuilding(result);
        }).catch(() => {
            if (active) setBuilding(null);
        });
        return () => { active = false; };
    }, [summary, attempt, created]);

    async function persist(changes) {
        setSaving(true);
        try {
            const saved = await saveUnits(summary.id, changes);
            const byId = new Map(saved.map(item => [item.id, item]));
            setBuilding(current => ({
                ...current,
                units: current.units.map(item => byId.get(item.id) || item),
            }));
            setRevision(value => value + 1);
        } finally {
            setSaving(false);
        }
    }

    if (!building) return <>
        {navigation(false)}
        {building === undefined ? <p role="status">Loading {summary.name}…</p> :
            <div role="alert" className="rounded-2xl bg-white p-5 break-words">
                <p>Could not load all units in {summary.name}. Check your connection or choose another building.</p>
                <button className="mt-3 font-bold" onClick={() => { setBuilding(undefined); setAttempt(n => n + 1); }}>Retry</button>
            </div>}
    </>;
    return <FilterProvider>
        <OwnedBuilding building={building} updateTrigger={revision}
            onPersist={unit => persist([unit])} onPersistUnits={persist}
            navigation={navigation} saving={saving} />
    </FilterProvider>;
}

export default function BuildingManager({ uid, verified }) {
    const [list, setList] = useState();
    const [selected, setSelected] = useState(null);
    const [adding, setAdding] = useState(false);
    const [created, setCreated] = useState();

    useEffect(() => {
        let active = true;
        listOwnedBuildings(uid).then(items => {
            if (!active) return;
            setSelected(selectedInTab(uid, items));
            setList(items);
        }).catch(() => { if (active) setList(null); });
        return () => { active = false; };
    }, [uid]);

    function choose(id, fresh) {
        setCreated(fresh);
        remember(uid, id);
        setSelected(id);
        setAdding(false);
    }

    if (list === undefined) return <p role="status">Loading your buildings…</p>;
    if (!list) return <div role="alert" className="p-6 bg-white rounded-xl">
        <p>Could not load your buildings. Check your connection and sign-in before trying again.</p>
        <button className="mt-3 font-bold" onClick={() => window.location.reload()}>Retry</button>
    </div>;
    if (adding || !list.length) {
        if (!verified) return <>
            <VerifyEmail />
            {list.length > 0 && <button className="mt-4 font-semibold" onClick={() => setAdding(false)}>Back to buildings</button>}
        </>;
        return <BuildingForm uid={uid} list={list} onCancel={() => setAdding(false)}
            onCreated={({ id, name, units }) => {
                setList([...list, { id, name, unitIds: units.map(unit => unit.id) }]);
                choose(id, { id, name, units });
            }} />;
    }
    const current = list.find(item => item.id === selected);
    const navigation = locked => (
        <section aria-label="Your buildings" className="mb-5 rounded-2xl bg-white border border-slate-200 p-4">
            <div className="flex flex-wrap items-center gap-3">
                <Building2 className="text-emerald-700 shrink-0" size={21} aria-hidden="true" />
                <label className="flex-1 min-w-0">
                    <span className="block text-xs font-semibold text-slate-500">Active building · {list.length} of {MAX_BUILDINGS}</span>
                    <select aria-label="Active building" disabled={locked || list.length === 1}
                        value={selected || ''} onChange={event => choose(event.target.value)}
                        className="mt-1 w-full text-sm py-1 font-bold text-slate-900 bg-white truncate disabled:opacity-100">
                        {!current && <option value="" disabled>Choose a building</option>}
                        {list.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                </label>
                {list.length < MAX_BUILDINGS && <button type="button" disabled={locked}
                    onClick={() => { setCreated(undefined); setAdding(true); }}
                    className="flex items-center gap-1 rounded-xl px-3 py-2.5 bg-emerald-50 text-emerald-800 font-bold text-sm disabled:opacity-50">
                    <Plus size={16} aria-hidden="true" /> Add building
                </button>}
            </div>
            {locked && <p className="mt-2 text-xs text-slate-600">Finish editing and return to the dashboard to switch buildings.</p>}
        </section>
    );
    if (!current) return <>{navigation(false)}<p>Choose a building to see its units, tenants and bills.</p></>;
    return <Workspace key={current.id} summary={current} navigation={navigation} created={created} />;
}
