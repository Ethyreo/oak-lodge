import { VerifyEmail } from './AccountTools';
import Directory from './Directory';
import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { rentDueForMonth, tenantAt } from '../domain/building';
import { getCurrentBillingMonth } from '../utils/dateUtils';
import { FilterProvider, useFilters } from '../context/FilterContext';
import { createOwnedBuilding, loadOwnedBuilding, saveUnit, saveUnits } from '../services/buildingStore';
import BuildingVisualMap from './BuildingVisualMap';
import Dashboard from './Dashboard';
import FilterBar from './FilterBar';
import LedgerTable from './LedgerTable';
import OwnedBulkUpdate from './OwnedBulkUpdate';
import OwnedUnitSheet from './OwnedUnitSheet';
import RentAlert from './RentAlert';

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
            return {
                BillingMonth: billingMonth,
                hasTenant: Boolean(record.tenantName || tenantAt(unit, billingMonth)),
                hasSavedAmount: record.rentAmount != null,
                UnitID: unit.id,
                UnitName: unit.name,
                TenantName: record.tenantName || tenantAt(unit, billingMonth)?.name || 'Vacant',
                RentStatus: record.rentStatus || 'unknown',
                RentAmount: rentDueForMonth(unit, billingMonth),
                Electricity: Number(record.elecBill) || 0,
                Water: Number(record.waterBill) || 0,
                Garbage: Number(record.garbageBill) || 0,
            };
        });
    });
}

function OwnedBuilding({ building, updateTrigger, onPersist, onPersistUnits }) {
    const { filters } = useFilters();
    const [selectedUnitId, setSelectedUnitId] = useState(null);
    const [panel, setPanel] = useState('home');
    const month = getCurrentBillingMonth();
    const floorGroups = useMemo(() => groupFloors(building.units), [building.units]);
    const view = useMemo(() => ({ floors: floorGroups }), [floorGroups]);
    const rows = useMemo(() => ledgerRows(building.units, month), [building.units, month]);
    const selectedUnit = building.units.find((unit) => unit.id === selectedUnitId) || null;

    return (
        <div>
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">{building.name}</h2>
            <p className="text-xs text-slate-500 font-medium mt-1 mb-4">Your building</p>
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
            <div className="flex flex-wrap gap-2 justify-end mb-4">
                {panel === 'home' && <button onClick={() => setPanel('directory')} className="bg-white font-semibold px-4 py-2 rounded-xl border border-slate-200">Tenant directory</button>}
                <button
                    type="button"
                    onClick={() => {
                        setSelectedUnitId(null);
                        setPanel(panel !== 'home' ? 'home' : 'bulk');
                    }}
                    className="bg-slate-900 text-white font-bold py-2.5 px-6 rounded-xl shadow-md hover:bg-slate-800 transition-colors"
                >
                    {panel !== 'home' ? 'Back to dashboard' : 'Bulk update'}
                </button>
            </div>
            {panel === 'directory' ? <Directory units={building.units} onSelect={setSelectedUnitId} /> : panel === 'bulk' ? (
                <OwnedBulkUpdate
                    units={building.units}
                    revision={updateTrigger}
                    onSave={onPersistUnits}
                />
            ) : (
                <>
                    <FilterBar building={view} />
                    <Dashboard building={view} />
                    <LedgerTable ledgerData={rows} documentTitle={building.name} />
                </>
            )}
            <AnimatePresence>
                {selectedUnit && (
                    <OwnedUnitSheet
                        key={selectedUnit.id}
                        buildingId={building.id} revision={updateTrigger}
                        unit={selectedUnit}
                        onClose={() => setSelectedUnitId(null)}
                        onPersist={onPersist}
                    />
                )}
            </AnimatePresence>
        </div>
    );
}

export default function BuildingManager({ uid, verified }) {
    const [building, setBuilding] = useState(undefined);
    const [name, setName] = useState('');
    const [floors, setFloors] = useState([emptyFloor(0), emptyFloor(1)]);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const [updateTrigger, setUpdateTrigger] = useState(0);

    useEffect(() => {
        let cancelled = false;
        loadOwnedBuilding(uid)
            .then((found) => {
                if (!cancelled) setBuilding(found);
            })
            .catch((err) => {
                if (!cancelled) {
                    setBuilding(false);
                    setMessage(err.message || 'The building could not be loaded.');
                }
            });
        return () => {
            cancelled = true;
        };
    }, [uid]);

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
            });
            setBuilding(created);
        } catch (err) {
            setMessage(err.message || 'The building could not be saved.');
        } finally {
            setBusy(false);
        }
    };

    const persistUnit = async (nextUnit) => {
        const saved = await saveUnit(building.id, nextUnit);
        setBuilding((current) => ({
            ...current,
            units: current.units.map((item) => (item.id === saved.id ? saved : item)),
        }));
        setUpdateTrigger((value) => value + 1);
        return saved;
    };

    const persistUnits = async (nextUnits) => {
        const saved = await saveUnits(building.id, nextUnits);
        const byId = new Map(saved.map((unit) => [unit.id, unit]));
        setBuilding((current) => ({
            ...current,
            units: current.units.map((unit) => byId.get(unit.id) || unit),
        }));
        setUpdateTrigger((value) => value + 1);
        return saved;
    };

    if (building === undefined) {
        return <p className="text-sm text-slate-500">Loading your building...</p>;
    }

    if (building === false) {
        return <div role="alert" className="p-6 bg-white rounded-xl">
            <p>Could not load your building. Check your connection and sign-in before trying again.</p>
            <button className="mt-3 font-bold" onClick={() => window.location.reload()}>Retry</button>
        </div>;
    }
    if (!building && !verified) return <VerifyEmail/>;
    if (!building) {
        return (
            <form onSubmit={createBuilding} className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 shadow-sm">
                <h2 className="text-2xl font-bold text-slate-900">Create your building</h2>
                <p className="text-sm text-slate-500 mt-2">One building for now. Up to 80 units, and each floor can have its own number.</p>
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
                {message && <p className="text-sm text-rose-600 mt-4">{message}</p>}
            </form>
        );
    }

    return (
        <FilterProvider>
            <OwnedBuilding
                building={building}
                updateTrigger={updateTrigger}
                onPersist={persistUnit}
                onPersistUnits={persistUnits}
            />
        </FilterProvider>
    );
}
