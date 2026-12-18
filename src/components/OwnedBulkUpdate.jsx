import MeterInputs from './MeterInputs';
import { meterCharge, paymentSummary } from '../domain/billing';
import React, { useState } from 'react';
import { CalendarDays, Droplet, IndianRupee, Save, Trash2, Users, Zap } from 'lucide-react';
import clsx from 'clsx';
import { addTenant, replaceTenantStay, tenantAt, billForMonth, cycleForMonth, isMonth } from '../domain/building';

import { getCurrentBillingMonth } from '../utils/dateUtils';

const STATUSES = ['paid', 'unpaid', 'overdue', 'unknown'];

function bill(value) {
    const amount = Number(value);
    return Number.isFinite(amount) && amount >= 0 ? amount : 0;
}

function openUnits(units) {
    return (units || []).filter((unit) => !unit.isPrivate);
}

function currentStay(unit) {
    return tenantAt(unit, getCurrentBillingMonth()) || null;
}

function buildTenantDraft(units) {
    const draft = {};
    openUnits(units).forEach((unit) => {
        const stay = currentStay(unit);
        draft[unit.id] = {
            name: stay?.name || '',
            phone: stay?.phone || '',
            joinMonth: stay?.joinMonth || '',
            leaveMonth: stay?.leaveMonth || '',
        };
    });
    return draft;
}

function buildMonthDraft(units, month) {
    const draft = {};
    openUnits(units).forEach((unit) => {
        const record = unit.monthlyRecords?.[month] || {};
        draft[unit.id] = {
            rentStatus: STATUSES.includes(record.rentStatus) ? record.rentStatus : 'unpaid',
            rentAmount: record.rentAmount == null ? (cycleForMonth(unit.rentCycles, month)?.amount ?? 0) : record.rentAmount,
            elecBill: record.elecBill || 0,
            waterBill: record.waterBill || 0,
            garbageBill: record.garbageBill || 0,
            meters: { ...record.meters },
            includesUtilities: false,
            isCustomRent: record.rentAmount != null,
        };
    });
    return draft;
}

function tenantChanged(unit, draft) {
    const stay = currentStay(unit);
    const name = draft.name.trim();
    const phone = draft.phone.trim();
    const leaveMonth = draft.leaveMonth || '';
    if (!stay && !name) return Boolean(phone || draft.joinMonth || leaveMonth);
    if (!stay) return true;
    return stay.name !== name
        || (stay.phone || '') !== phone
        || stay.joinMonth !== draft.joinMonth
        || (stay.leaveMonth || '') !== leaveMonth;
}

export default function OwnedBulkUpdate({ units, revision, onSave, buildingName }) {
    const [tab, setTab] = useState('tenants');
    const [month, setMonth] = useState(getCurrentBillingMonth());
    const [tenantState, setTenantState] = useState(() => ({ revision, draft: buildTenantDraft(units) }));
    const [monthState, setMonthState] = useState(() => ({
        revision,
        month,
        draft: buildMonthDraft(units, month),
    }));
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState('');
    const [confirmMonth, setConfirmMonth] = useState(false);

    if (tenantState.revision !== revision && tab === 'tenants') {
        setTenantState({ revision, draft: buildTenantDraft(units) });
    }
    if ((monthState.revision !== revision && tab === 'month') || monthState.month !== month) {
        setMonthState({ revision, month, draft: buildMonthDraft(units, month) });
        if (confirmMonth) setConfirmMonth(false);
    }

    const tenantDraft = tenantState.revision === revision ? tenantState.draft : buildTenantDraft(units);
    const monthDraft = monthState.revision === revision && monthState.month === month
        ? monthState.draft
        : buildMonthDraft(units, month);
    const visible = openUnits(units);

    const setTenant = (unitId, field, value) => {
        setNotice('');
        setTenantState((current) => ({
            ...current,
            draft: {
                ...current.draft,
                [unitId]: { ...current.draft[unitId], [field]: value },
            },
        }));
    };

    const setMonthField = (unitId, field, value) => {
        setNotice('');
        setConfirmMonth(false);
        setMonthState((current) => {
            const row = { ...current.draft[unitId], [field]: value };
            if (field === 'meter') {
                const { key, meter } = value;
                delete row.meter;
                const amount = key + 'Bill';
                if (meter && !row.meters[key]) row['manual' + key] = row[amount];
                row.meters = { ...row.meters };
                if (meter) {
                    row.meters[key] = meter;
                    try { row[amount] = meterCharge(meter).charge; } catch { row[amount] = ''; }
                } else {
                    delete row.meters[key];
                    row[amount] = row['manual' + key] ?? row[amount];
                }
            }
            if (field === 'includesUtilities') {
                row.meters = { ...row.meters };
                if (value) {
                    row.previousMeter = row.meters.water;
                    delete row.meters.water;
                } else if (row.previousMeter) row.meters.water = row.previousMeter;
                if (value) {
                    row.previousWater = row.waterBill;
                    row.previousGarbage = row.garbageBill;
                }
                row.waterBill = value ? 0 : row.previousWater ?? row.waterBill;
                row.garbageBill = value ? 0 : row.previousGarbage ?? row.garbageBill;
            }
            return { ...current, draft: { ...current.draft, [unitId]: row } };
        });
    };

    const saveTenants = async () => {
        setNotice('');
        const next = [];
        try {
            visible.forEach((unit) => {
                const draft = tenantDraft[unit.id];
                if (!draft || !tenantChanged(unit, draft)) return;
                try {
                    const stay = currentStay(unit);
                    const tenants = stay
                        ? replaceTenantStay(unit.tenants, { ...draft, id: stay.id })
                        : addTenant(unit.tenants, draft);
                    next.push({ ...unit, tenants });
                } catch (err) {
                    throw new Error(`${unit.name}: ${err.message}`);
                }
            });
        } catch (err) {
            setNotice(err.message);
            return;
        }
        if (next.length === 0) {
            setNotice('Nothing new to save.');
            return;
        }
        setSaving(true);
        try {
            await onSave(next);
            setNotice('Tenants saved to the building.');
        } catch (err) {
            setNotice(err.message || 'The tenants could not be saved.');
        } finally {
            setSaving(false);
        }
    };

    const saveMonth = async () => {
        if (!isMonth(month)) return setNotice('Select a valid billing month.');
        try {
            const initial = buildMonthDraft(units, month);
            const next = visible.flatMap(unit => {
                const draft = monthDraft[unit.id];
                const prior = unit.monthlyRecords[month];
                if (prior && JSON.stringify(initial[unit.id]) === JSON.stringify(draft)) return [];
                const record = billForMonth(unit, month, draft);
                return [{ ...unit, monthlyRecords: { ...unit.monthlyRecords, [month]: record } }];
            });
            if (!next.length) return setNotice('Nothing new to save.');
            if (!confirmMonth && next.some(item => units.find(unit => unit.id === item.id).monthlyRecords[month])) {
                setConfirmMonth(true);
                setNotice('This month already has bills. Save again to replace the edited rows.');
                return;
            }
            setSaving(true);
            setNotice('');
            await onSave(next);
            setConfirmMonth(false);
            setNotice('This month was saved to the building.');
        } catch (err) {
            setNotice(err.message || 'This month could not be saved.');
        } finally {
            setSaving(false);
        }
    };

    const markAllPaid = () => {
        setConfirmMonth(false);
        const locked = new Set(visible.filter(u => u.monthlyRecords[month]?.payments?.length).map(u => u.id));
        setNotice(locked.size ? 'Units with recorded payments keep their balances.' : '');
        setMonthState((current) => {
            const draft = { ...current.draft };
            Object.keys(draft).forEach((unitId) => {
                if (!locked.has(unitId)) draft[unitId] = { ...draft[unitId], rentStatus: 'paid' };
            });
            return { ...current, draft };
        });
    };

    return (
        <fieldset disabled={saving} className="bg-white border border-slate-200 rounded-[2rem] p-6 sm:p-8 mb-8 shadow-sm min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                    <h2 className="text-xl font-bold text-slate-900 tracking-tight">Bulk update</h2>
                    <p className="text-sm font-semibold text-emerald-800 break-words">{buildingName}</p>
                    <p className="text-xs text-slate-500 font-medium tracking-wide mt-1">Save each tab before switching. Monthly bills create a row for every unit.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={() => { setNotice(''); setConfirmMonth(false); setTab('tenants'); }}
                        className={clsx('px-4 py-2 rounded-xl text-sm font-bold', tab === 'tenants' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600')}
                    >
                        Tenants
                    </button>
                    <button
                        type="button"
                        onClick={() => { setNotice(''); setTab('month'); }}
                        className={clsx('px-4 py-2 rounded-xl text-sm font-bold', tab === 'month' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600')}
                    >
                        Monthly bills
                    </button>
                </div>
            </div>

            {tab === 'tenants' ? (
                <div className="overflow-x-auto">
                    <div className="min-w-[720px]">
                        <div className="grid grid-cols-[1.1fr_1.3fr_1fr_1fr_1fr] gap-3 mb-3 pb-3 border-b border-slate-100">
                            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1"><Users size={12} /> Unit</div>
                            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Tenant</div>
                            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Phone</div>
                            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Move in</div>
                            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Move out</div>
                        </div>
                        <div className="space-y-3">
                            {visible.map((unit) => {
                                const draft = tenantDraft[unit.id] || {};
                                return (
                                    <div key={unit.id} className="grid grid-cols-[1.1fr_1.3fr_1fr_1fr_1fr] gap-3 items-center">
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-slate-900 truncate">{unit.name}</p>
                                            <p className="text-[10px] text-slate-500">Unit {unit.id}</p>
                                        </div>
                                        <input value={draft.name || ''} onChange={(event) => setTenant(unit.id, 'name', event.target.value)} className="min-w-0 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm" aria-label={`Tenant name ${unit.id}`} placeholder="Name" />
                                        <input value={draft.phone || ''} onChange={(event) => setTenant(unit.id, 'phone', event.target.value)} className="min-w-0 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm" aria-label={`Tenant phone ${unit.id}`} placeholder="Phone" />
                                        <input type="month" value={draft.joinMonth || ''} onChange={(event) => setTenant(unit.id, 'joinMonth', event.target.value)} className="min-w-0 max-w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-2 text-sm" aria-label={`Move in ${unit.id}`} />
                                        <input type="month" value={draft.leaveMonth || ''} onChange={(event) => setTenant(unit.id, 'leaveMonth', event.target.value)} className="min-w-0 max-w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-2 text-sm" aria-label={`Move out ${unit.id}`} />
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            ) : (
                <div>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                        <label className="relative">
                            <CalendarDays size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input type="month" value={month} onChange={(event) => { setNotice(''); setMonth(event.target.value); }} aria-label="Billing month" className="bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2.5 text-sm font-bold" />
                        </label>
                        <button type="button" onClick={markAllPaid} disabled={saving} className="border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-bold text-slate-700 disabled:opacity-50">
                            Mark all paid
                        </button>
                    </div>
                    <p className="text-sm text-slate-600 mb-4">Enter manual charges or tick a meter to calculate usage. Check the prior reading and rate before saving. Edit installments in Payments.</p>
                    <div className="overflow-x-auto">
                        <div className="min-w-[860px]">
                            <div className="grid grid-cols-[1.3fr_0.9fr_0.8fr_1fr_0.8fr_0.8fr_0.8fr_0.8fr] gap-3 mb-3 pb-3 border-b border-slate-100 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                                <div>Unit</div>
                                <div className="text-center">Rent</div>
                                <div className="text-center">Status</div>
                                <div className="text-center">Amount</div>
                                <div className="text-center text-amber-500"><Zap size={12} className="inline" /> Elec</div>
                                <div className="text-center text-blue-500"><Droplet size={12} className="inline" /> Water</div>
                                <div className="text-center"><Trash2 size={12} className="inline" /> Trash</div>
                                <div className="text-center text-slate-700">Total</div>
                            </div>
                            <div className="space-y-3">
                                {visible.map((unit) => {
                                    const draft = monthDraft[unit.id];
                                    if (!draft) return null;
                                    const balance = paymentSummary(unit.monthlyRecords[month]);
                                    const locked = balance.payments.length > 0;
                                    const invalidMeter = Object.keys(draft.meters).some(key => draft[key + 'Bill'] === '');
                                    const total = bill(draft.isCustomRent ? draft.rentAmount : (cycleForMonth(unit.rentCycles, month)?.amount ?? 0))
                                        + bill(draft.elecBill)
                                        + bill(draft.waterBill)
                                        + bill(draft.garbageBill);
                                    return (
                                        <div key={unit.id} className="grid grid-cols-[1.3fr_0.9fr_0.8fr_1fr_0.8fr_0.8fr_0.8fr_0.8fr] gap-3 items-center">
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-slate-900 truncate">{unit.name}</p>
                                                <p className="text-[10px] text-slate-500">Unit {unit.id}</p>
                                            </div>
                                            <label className="flex items-center justify-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                                <input type="checkbox" disabled={locked} checked={draft.isCustomRent} onChange={(event) => setMonthField(unit.id, 'isCustomRent', event.target.checked)} aria-label={`Custom rent ${unit.id}`} />
                                                Custom
                                            </label>
                                            <select disabled={locked} value={locked ? balance.status : draft.rentStatus} onChange={(event) => setMonthField(unit.id, 'rentStatus', event.target.value)} aria-label={`Rent status ${unit.id}`} className={clsx('text-xs font-bold uppercase rounded-lg px-1 py-2 border text-center', draft.rentStatus === 'paid' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : draft.rentStatus === 'overdue' ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-amber-50 text-amber-700 border-amber-200')}>
                                                {locked && balance.status === "partial" && <option value="partial">Partial</option>}
                                                <option value="paid">Paid</option>
                                                <option value="unpaid">Unpaid</option>
                                                <option value="overdue">Overdue</option>
                                                <option value="unknown">Unknown</option>
                                            </select>
                                            {draft.isCustomRent ? (
                                                <input type="number" min="0" disabled={locked} value={draft.rentAmount} onChange={(event) => setMonthField(unit.id, 'rentAmount', event.target.value)} aria-label={`Rent amount ${unit.id}`} className="min-w-0 border border-amber-300 rounded-lg px-2 py-2 text-sm font-bold text-center" />
                                            ) : (
                                                <div className="bg-slate-50 border border-slate-100 rounded-lg px-2 py-2 text-center text-sm font-bold">{(cycleForMonth(unit.rentCycles, month)?.amount ?? 0)}</div>
                                            )}
                                            <input type="number" min="0" disabled={Boolean(draft.meters.elec)} value={draft.elecBill} onChange={(event) => setMonthField(unit.id, 'elecBill', event.target.value)} aria-label={`Electricity ${unit.id}`} className="min-w-0 border border-slate-200 rounded-lg px-2 py-2 text-sm font-bold text-center" />
                                            <input type="number" min="0" value={draft.waterBill} disabled={draft.includesUtilities || Boolean(draft.meters.water)} onChange={(event) => setMonthField(unit.id, 'waterBill', event.target.value)} aria-label={`Water ${unit.id}`} className="min-w-0 border border-slate-200 rounded-lg px-2 py-2 text-sm font-bold text-center disabled:bg-slate-100" />
                                            <input type="number" min="0" value={draft.garbageBill} disabled={draft.includesUtilities} onChange={(event) => setMonthField(unit.id, 'garbageBill', event.target.value)} aria-label={`Garbage ${unit.id}`} className="min-w-0 border border-slate-200 rounded-lg px-2 py-2 text-sm font-bold text-center disabled:bg-slate-100" />
                                            <div className="bg-slate-900 text-white rounded-lg px-2 py-2 text-center text-sm font-bold flex items-center justify-center gap-1">
                                                <IndianRupee size={12} />{invalidMeter ? '—' : total.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                                            </div>
                                            <MeterInputs unit={unit} month={month} draft={draft} change={(key, meter) => setMonthField(unit.id, 'meter', { key, meter })}/>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                    <label className="mt-4 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                        <input
                            type="checkbox"
                            checked={visible.every((unit) => monthDraft[unit.id]?.includesUtilities)}
                            onChange={(event) => {
                                visible.forEach((unit) => setMonthField(unit.id, 'includesUtilities', event.target.checked));
                            }}
                        />
                        Water and garbage are included in rent
                    </label>
                </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-6">
                <p role="status" className="text-sm text-slate-600">{notice}</p>
                <button
                    type="button"
                    onClick={tab === 'tenants' ? saveTenants : saveMonth}
                    disabled={saving}
                    className="bg-slate-900 text-white font-bold py-2.5 px-6 rounded-xl flex items-center justify-center gap-2 disabled:opacity-60"
                >
                    <Save size={16} />
                    {saving ? 'Saving...' : confirmMonth && tab === 'month' ? 'Save and replace' : 'Save all'}
                </button>
            </div>
        </fieldset>
    );
}
