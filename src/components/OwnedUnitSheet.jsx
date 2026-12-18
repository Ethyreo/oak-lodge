import BillDetails from './BillDetails';
import { paymentSummary } from '../domain/billing';
import VersionHistory from './VersionHistory';
import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { X, Edit2, Save, Phone, IndianRupee, Zap, Droplet, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { addRentCycle, addTenant, tenantAt, billForMonth } from '../domain/building';
import { getCurrentRentRecord, getCurrentRentAmount } from '../utils/rentUtils';
import { getCurrentBillingMonth } from '../utils/dateUtils';


const RENT_STATUS = new Set(['paid', 'unpaid', 'overdue', 'unknown']);

function formatCurrency(amount) {
    if (amount === undefined || amount === null || amount === '' || amount === 'N/A') return 'N/A';
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 2,
    }).format(amount);
}

function sameCycle(left, right) {
    if (!left || !right) return false;
    return left.startMonth === right.startMonth
        && (left.endMonth || null) === (right.endMonth || null)
        && Number(left.amount) === Number(right.amount);
}

function formFromUnit(unit, month) {
    const records = unit.monthlyRecords?.[month] || {};
    const activeRentCycle = getCurrentRentRecord(unit, month) || {};
    return {
        name: unit.name || '',
        type: unit.type || '',
        contact: unit.contact || '',
        rentAmount: activeRentCycle.amount ?? '',
        rentStart: activeRentCycle.startMonth || month,
        rentEnd: activeRentCycle.endMonth || '',
        rentStatus: RENT_STATUS.has(records.rentStatus) ? records.rentStatus : 'unknown',
        elecUnit: unit.elecUnit || '',
        elecBill: records.elecBill || 0,
        waterConn: unit.waterConn || '',
        waterBill: records.waterBill || 0,
        garbageBill: records.garbageBill || 0,
    };
}

export default function OwnedUnitSheet({ initialMonth, buildingId, buildingName, revision, unit, onClose, onPersist }) {
    const currentMonth = getCurrentBillingMonth();
    const records = unit.monthlyRecords?.[currentMonth] || {};
    const activeRentCycle = getCurrentRentRecord(unit, currentMonth) || {};
    const displayRent = getCurrentRentAmount(unit, currentMonth);
    const rentCycles = unit.rentCycles || unit.rentHistory || [];
    const tenants = unit.tenants || [];
    const activeTenant = tenantAt(unit, currentMonth);

    const [isEditing, setIsEditing] = useState(false);
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState('');
    const [formData, setFormData] = useState(() => formFromUnit(unit, currentMonth));
    const [recordForm, setRecordForm] = useState({ amount: '', startMonth: '', endMonth: '' });
    const [tenantForm, setTenantForm] = useState({ name: '', phone: '', joinMonth: '', leaveMonth: '' });

    const [removal, setRemoval] = useState(null);

    const isOverdue = records.rentStatus === 'overdue';

    const handleChange = (event) => {
        setFormData({ ...formData, [event.target.name]: event.target.value });
    };

    const commit = async (nextUnit) => {
        setNotice('');
        setSaving(true);
        try {
            await onPersist(nextUnit);
            setNotice('Saved to the building.');
            return true;
        } catch (err) {
            setNotice(err.message || 'The unit could not be saved.');
            return false;
        } finally {
            setSaving(false);
        }
    };

    const removeRecord = async () => {
        const next = { ...unit, monthlyRecords: { ...unit.monthlyRecords } };
        if (removal.month) delete next.monthlyRecords[removal.month];
        else next.tenants = tenants.filter(t => t.id !== removal.id);
        if (await commit(next)) {
            setFormData(formFromUnit(next, currentMonth));
            setRemoval(null);
            setNotice('Removed. The previous version is in Unit history.');
        }
    };

    const handleSave = async () => {
        const name = formData.name.trim();
        if (!name || name.length >= 80) {
            setNotice('Enter a unit name under 80 characters.');
            return;
        }

        const active = getCurrentRentRecord(unit, currentMonth);
        const formEnd = formData.rentEnd || null;
        const typedAmount = formData.rentAmount === '' || formData.rentAmount == null
            ? null
            : Number(formData.rentAmount);
        const rentChanged = active
            ? typedAmount !== Number(active.amount)
                || (formData.rentStart || '') !== (active.startMonth || '')
                || formEnd !== (active.endMonth || null)
            : typedAmount != null || Boolean(formData.rentEnd);

        let nextCycles = rentCycles;
        if (rentChanged) {
            try {
                const remaining = rentCycles.filter((cycle) => cycle !== active && !sameCycle(cycle, active));
                nextCycles = addRentCycle(remaining, {
                    amount: formData.rentAmount,
                    startMonth: formData.rentStart,
                    endMonth: formEnd,
                });
            } catch (err) {
                setNotice(err.message);
                return;
            }
        }

        const monthlyRecords = { ...(unit.monthlyRecords || {}) };
        const billingChanged = ['rentStatus', 'elecBill', 'waterBill', 'garbageBill']
            .some(key => String(formData[key]) !== String(formFromUnit(unit, currentMonth)[key]));
        if (billingChanged) {
            try {
                monthlyRecords[currentMonth] = billForMonth({ ...unit, rentCycles: nextCycles }, currentMonth, {
                    ...formData, isCustomRent: records.rentAmount != null, rentAmount: records.rentAmount,
                });
            } catch (err) {
                setNotice(err.message);
                return;
            }
        }

        const saved = await commit({
            ...unit,
            name,
            type: formData.type.trim() || 'Residence',
            contact: formData.contact.trim(),
            elecUnit: formData.elecUnit.trim(),
            waterConn: formData.waterConn.trim(),
            rentCycles: nextCycles,
            monthlyRecords,
        });
        if (saved) setIsEditing(false);
    };

    const handleAddRentRecord = async () => {
        try {
            const nextCycles = addRentCycle(rentCycles, recordForm);
            const saved = await commit({ ...unit, rentCycles: nextCycles });
            if (saved) setRecordForm({ amount: '', startMonth: '', endMonth: '' });
        } catch (err) {
            setNotice(err.message);
        }
    };

    const handleAddTenant = async () => {
        try {
            const nextTenants = addTenant(tenants, tenantForm);
            const saved = await commit({ ...unit, tenants: nextTenants });
            if (saved) setTenantForm({ name: '', phone: '', joinMonth: '', leaveMonth: '' });
        } catch (err) {
            setNotice(err.message);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={saving ? undefined : onClose}
                className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
            />
            <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                className="relative bg-white rounded-t-[2rem] p-6 sm:p-8 max-h-[90vh] overflow-y-auto overflow-x-hidden shadow-2xl border-t border-slate-200 w-full max-w-5xl mx-auto"
            >
                <div className="w-12 h-1.5 bg-slate-200 rounded-full mx-auto mb-6" />

                <div className="flex justify-between items-start mb-6">
                    <div className="flex-1 mr-4 min-w-0">
                        <p className="text-xs font-bold text-emerald-800 break-words mb-1">{buildingName}</p>
                        {isEditing ? (
                            <div className="space-y-2">
                                <input name="name" value={formData.name} onChange={handleChange} className="w-full text-2xl font-bold text-slate-900 tracking-tight border-b-2 border-slate-300 focus:border-slate-800 outline-none bg-transparent pb-1" placeholder="Unit Name" aria-label="Unit name" />
                                <input name="type" value={formData.type} onChange={handleChange} className="w-full text-slate-500 font-medium tracking-wide border-b border-slate-200 focus:border-slate-500 outline-none bg-transparent pb-1" placeholder="Unit Type" aria-label="Unit type" />
                            </div>
                        ) : (
                            <>
                                <h2 className="text-2xl font-bold text-slate-900 tracking-tight">{unit.name}</h2>
                                <p className="text-slate-500 font-medium tracking-wide mt-1">{unit.type} • Unit {unit.id}</p>
                                {activeTenant ? (
                                    <p className="text-sm font-bold text-emerald-600 mt-1.5 flex items-center gap-1.5">
                                        <span className="w-2 h-2 bg-emerald-500 rounded-full inline-block" />
                                        {activeTenant.name}
                                    </p>
                                ) : (
                                    <p className="text-sm font-bold text-slate-400 mt-1.5">Vacant</p>
                                )}
                            </>
                        )}
                    </div>

                    <div className="flex gap-2">
                        {!unit.isPrivate && (
                            <button
                                type="button"
                                onClick={isEditing ? handleSave : () => {
                                    setNotice('');
                                    setFormData(formFromUnit(unit, currentMonth));
                                    setIsEditing(true);
                                }}
                                disabled={saving}
                                aria-label={isEditing ? 'Save unit' : 'Edit unit'}
                                className={clsx('flex items-center gap-1 text-sm font-semibold px-3 py-2 rounded-full transition-colors disabled:opacity-60', isEditing ? 'bg-emerald-100 text-emerald-600 hover:bg-emerald-200' : 'bg-blue-50 text-blue-600 hover:bg-blue-100')}
                            >
                                {isEditing ? <><Save size={16} /> Save</> : <><Edit2 size={16} /> Edit</>}
                            </button>
                        )}
                        <button type="button" disabled={saving} onClick={onClose} aria-label="Close unit" className="p-2 bg-slate-100 text-slate-500 rounded-full hover:bg-slate-200 transition-colors">
                            <X size={20} />
                        </button>
                    </div>
                </div>

                {unit.isPrivate ? (
                    <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 text-center">
                        <p className="text-slate-500 italic">This is a private residence. Management details are hidden.</p>
                    </div>
                ) : (
                    <div className="space-y-4 pb-4">
                        {isEditing ? (
                            <div className="flex flex-col gap-3 mb-2 p-4 bg-slate-50 rounded-2xl border border-slate-100">
                                <div>
                                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Contact Details</label>
                                    <input name="contact" value={formData.contact} onChange={handleChange} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-slate-400" placeholder="+91 XXXX XXXX" aria-label="Contact" />
                                </div>
                                <div>
                                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Rent Status</label>
                                    <select disabled={Boolean(records.payments?.length)} name="rentStatus" value={records.payments?.length ? paymentSummary(records).status : formData.rentStatus} onChange={handleChange} className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-slate-400" aria-label="Rent status">
                                        {records.payments?.length > 0 && <option value="partial">Partial</option>}
                                        <option value="unknown">Unknown</option>
                                        <option value="paid">Paid</option>
                                        <option value="unpaid">Unpaid</option>
                                        <option value="overdue">Overdue</option>
                                    </select>
                                </div>
                            </div>
                        ) : (
                            <div className="flex flex-wrap gap-4 mb-2">
                                {unit.contact ? (
                                    <a href={`tel:${unit.contact}`} className="flex items-center gap-2 min-w-0 bg-slate-900 text-white px-4 py-2.5 rounded-xl text-sm font-semibold tracking-wide hover:bg-slate-800 transition-colors flex-1 justify-center">
                                        <Phone size={16} />
                                        <span className="truncate">{unit.contact}</span>
                                    </a>
                                ) : (
                                    <div className="flex items-center gap-2 bg-slate-100 text-slate-500 px-4 py-2.5 rounded-xl text-sm font-semibold tracking-wide flex-1 justify-center">
                                        <Phone size={16} />
                                        No contact
                                    </div>
                                )}
                                <div className={clsx(
                                    'flex items-center justify-center px-4 py-2.5 rounded-xl text-sm font-bold uppercase tracking-widest flex-1',
                                    isOverdue ? 'bg-rose-50 text-rose-600 border border-rose-100' :
                                        records.rentStatus === 'paid' ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-amber-50 text-amber-600 border border-amber-100'
                                )}>
                                    {paymentSummary(records).status} status
                                </div>
                            </div>
                        )}

                        {!isEditing && <BillDetails unit={unit} initialMonth={initialMonth || currentMonth} saving={saving} commit={commit} />}

                        <div className="bg-[#F8FAFC] border border-slate-100 p-4 rounded-2xl flex items-center justify-between">
                            <div className="flex items-center gap-3 w-full">
                                <div className="w-10 h-10 bg-white rounded-xl shadow-sm flex items-center justify-center text-slate-700 shrink-0">
                                    <IndianRupee size={20} />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex justify-between items-end mb-1 gap-2">
                                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Rent Cycle</p>
                                        {!isEditing && activeRentCycle.startMonth && (
                                            <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-md">
                                                {activeRentCycle.startMonth} to {activeRentCycle.endMonth || 'Running'}
                                            </span>
                                        )}
                                    </div>

                                    {isEditing ? (
                                        <div className="flex flex-col gap-2 mt-2">
                                            <div className="flex items-center gap-2">
                                                <span className="text-[10px] font-bold text-slate-400 w-12">Amt:</span>
                                                <input type="number" name="rentAmount" value={formData.rentAmount} onChange={handleChange} className="flex-1 min-w-0 bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-sm font-bold outline-none focus:border-slate-400" aria-label="Current rent amount" />
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span className="text-[10px] font-bold text-slate-400 w-12">Start:</span>
                                                <input type="month" name="rentStart" value={formData.rentStart} onChange={handleChange} className="flex-1 min-w-0 bg-white border border-slate-200 rounded-lg px-3 py-1 text-xs font-bold outline-none text-slate-600" aria-label="Current rent start" />
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span className="text-[10px] font-bold text-slate-400 w-12">End:</span>
                                                <input type="month" name="rentEnd" value={formData.rentEnd} onChange={handleChange} className="flex-1 min-w-0 bg-white border border-slate-200 rounded-lg px-3 py-1 text-xs font-bold outline-none text-slate-600" aria-label="Current rent end" />
                                            </div>
                                            <p className="text-[10px] text-slate-400">Leave the end empty to keep this rent running. Change billed amounts in Bulk update.</p>
                                        </div>
                                    ) : (
                                        <p className="text-lg font-bold text-slate-900">{formatCurrency(displayRent)}</p>
                                    )}
                                </div>
                            </div>
                        </div>

                        <div className="bg-white border border-slate-200 p-4 rounded-2xl">
                            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Rent records</p>
                            <ul className="space-y-2 mb-4">
                                {[...rentCycles].sort((a, b) => (a.startMonth < b.startMonth ? -1 : 1)).map((cycle, index) => (
                                    <li key={`${cycle.startMonth}-${cycle.endMonth || 'running'}-${index}`} className="flex items-center justify-between gap-3 text-sm">
                                        <span className="text-slate-600">{cycle.startMonth} to {cycle.endMonth || 'Running'}</span>
                                        <span className="font-bold text-slate-900">{formatCurrency(cycle.amount)}</span>
                                    </li>
                                ))}
                                {rentCycles.length === 0 && (
                                    <li className="text-sm text-slate-400">No rent records yet.</li>
                                )}
                            </ul>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <input type="number" min="0" value={recordForm.amount} onChange={(event) => setRecordForm({ ...recordForm, amount: event.target.value })} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm" placeholder="Amount" aria-label="Rent amount" />
                                <input type="month" value={recordForm.startMonth} onChange={(event) => setRecordForm({ ...recordForm, startMonth: event.target.value })} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm" aria-label="Rent start month" />
                                <input type="month" value={recordForm.endMonth} onChange={(event) => setRecordForm({ ...recordForm, endMonth: event.target.value })} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm" aria-label="Rent end month" />
                            </div>
                            <p className="text-[10px] text-slate-400 mt-2">Leave the end month empty if this is the rent still running.</p>
                            <button type="button" onClick={handleAddRentRecord} disabled={saving || isEditing} className="mt-3 w-full sm:w-auto bg-slate-900 text-white text-sm font-bold px-4 py-2 rounded-xl disabled:opacity-60">Add rent record</button>
                        </div>

                        <div className="bg-white border border-slate-200 p-4 rounded-2xl">
                            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Tenants</p>
                            <ul className="space-y-2 mb-4">
                                {tenants.map((tenant) => (
                                    <li key={tenant.id} className="flex flex-wrap items-center justify-between gap-3 text-sm">
                                        <span className="text-slate-700 min-w-0 truncate">{tenant.name}{tenant.phone ? ` · ${tenant.phone}` : ''}</span>
                                        <span className="text-slate-500 shrink-0">{tenant.joinMonth} to {tenant.leaveMonth || 'Living here'}</span>
                                        <button type="button" className="text-rose-700 font-semibold p-2" disabled={saving || isEditing} aria-label={'Remove stay ' + tenant.name} onClick={() => setRemoval({id:tenant.id, label:tenant.name + ' · ' + tenant.joinMonth})}>Remove stay</button>
                                    </li>
                                ))}
                                {tenants.length === 0 && <li className="text-sm text-slate-400">No tenants yet.</li>}
                            </ul>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input value={tenantForm.name} onChange={(event) => setTenantForm({ ...tenantForm, name: event.target.value })} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm" placeholder="Tenant name" aria-label="Tenant name" />
                                <input value={tenantForm.phone} onChange={(event) => setTenantForm({ ...tenantForm, phone: event.target.value })} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm" placeholder="Phone, optional" aria-label="Tenant phone" />
                                <input type="month" value={tenantForm.joinMonth} onChange={(event) => setTenantForm({ ...tenantForm, joinMonth: event.target.value })} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm" aria-label="Move-in month" />
                                <input type="month" value={tenantForm.leaveMonth} onChange={(event) => setTenantForm({ ...tenantForm, leaveMonth: event.target.value })} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm" aria-label="Move-out month" />
                            </div>
                            <p className="text-[10px] text-slate-400 mt-2">Leave the move-out empty if they still live here.</p>
                            <button type="button" onClick={handleAddTenant} disabled={saving || isEditing} className="mt-3 w-full sm:w-auto bg-slate-900 text-white text-sm font-bold px-4 py-2 rounded-xl disabled:opacity-60">Save tenant</button>
                        </div>

                        <details className="rounded-2xl border border-slate-200 p-4">
                            <summary className="cursor-pointer font-bold text-slate-800">Saved bills ({Object.keys(unit.monthlyRecords).length})</summary>
                            {Object.entries(unit.monthlyRecords).sort().reverse().map(([month,bill]) => <div key={month} className="flex flex-wrap justify-between items-center py-2 border-b border-slate-100 text-sm">
                                <span>{month} · Rent {bill.rentAmount == null ? 'unknown' : formatCurrency(bill.rentAmount)} · {paymentSummary(bill).status}{bill.payments?.length ? " · Void payments before removal" : ""}</span>
                                <button type="button" className="p-2 text-rose-700 font-semibold" disabled={saving || isEditing || Boolean(bill.payments?.length)} aria-label={'Remove bill ' + month} onClick={() => setRemoval({month,label:'bill for '+month})}>Remove bill</button>
                            </div>)}
                        </details>
                        <VersionHistory key={revision} buildingId={buildingId} unit={unit} disabled={saving || isEditing}
                            onRestore={async (next) => {
                                const saved = await commit(next);
                                if (saved) {
                                    setFormData(formFromUnit(next, currentMonth));
                                    setNotice('Version restored. The replaced version stays in history.');
                                }
                                return saved;
                            }}/>
                        {removal && <div role="alertdialog" aria-label="Confirm removal" className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
                            <div className="bg-white rounded-2xl p-6 max-w-sm space-y-3">
                                <h3 className="font-bold">Remove {removal.label}?</h3>
                                <p className="text-sm">This removes it from active records. Restore the previous unit version from history if needed. Saved bills keep the names recorded on them.</p>
                                <button type="button" className="p-3 text-rose-700 font-bold" disabled={saving} onClick={removeRecord}>Confirm removal</button>
                                <button type="button" className="p-3" disabled={saving} onClick={() => setRemoval(null)}>Cancel</button>
                                {notice && <p role="status">{notice}</p>}
                            </div>
                        </div>}
                        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest pt-4 pb-1">Utilities ({currentMonth}) {records.meters && "· Edit readings in Bulk update"}</h3>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm flex flex-col min-w-0">
                                <div className="flex items-start justify-between mb-3 gap-2">
                                    <div className="p-2 bg-yellow-50 text-yellow-600 rounded-lg shrink-0">
                                        <Zap size={18} />
                                    </div>
                                    {isEditing ? (
                                        <input name="elecUnit" value={formData.elecUnit} onChange={handleChange} className="w-full min-w-0 text-right bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-[10px] font-bold uppercase outline-none" placeholder="Meter Name" aria-label="Electricity meter" />
                                    ) : (
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest bg-slate-100 px-2 py-1 rounded-md text-right truncate max-w-[100px]">{unit.elecUnit}</span>
                                    )}
                                </div>
                                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1 mt-auto">Electricity</p>
                                {isEditing ? (
                                    <input type="number" disabled={Boolean(records.meters?.elec)} name="elecBill" value={formData.elecBill} onChange={handleChange} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-sm font-bold outline-none" aria-label="Electricity bill" />
                                ) : (
                                    <p className="text-lg font-bold text-slate-900">{formatCurrency(records.elecBill)}</p>
                                )}
                            </div>

                            <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm flex flex-col min-w-0">
                                <div className="flex items-start justify-between mb-3 gap-2">
                                    <div className="p-2 bg-blue-50 text-blue-500 rounded-lg shrink-0">
                                        <Droplet size={18} />
                                    </div>
                                    {isEditing ? (
                                        <input name="waterConn" value={formData.waterConn} onChange={handleChange} className="w-full min-w-0 text-right bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-[10px] font-bold uppercase outline-none" placeholder="Conn. Name" aria-label="Water connection" />
                                    ) : (
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest bg-slate-100 px-2 py-1 rounded-md text-right truncate max-w-[100px]">{unit.waterConn}</span>
                                    )}
                                </div>
                                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1 mt-auto">Water</p>
                                {isEditing ? (
                                    <input type="number" disabled={Boolean(records.meters?.water)} name="waterBill" value={formData.waterBill} onChange={handleChange} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-sm font-bold outline-none" aria-label="Water bill" />
                                ) : (
                                    <p className="text-lg font-bold text-slate-900">{formatCurrency(records.waterBill)}</p>
                                )}
                            </div>

                            <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm col-span-2">
                                <div className="flex items-center gap-3">
                                    <div className="p-2 bg-slate-50 text-slate-600 rounded-lg border border-slate-100 shrink-0">
                                        <Trash2 size={18} />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Garbage Collection</p>
                                        {isEditing ? (
                                            <input type="number" name="garbageBill" value={formData.garbageBill} onChange={handleChange} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-sm font-bold outline-none" aria-label="Garbage bill" />
                                        ) : (
                                            <p className="text-lg font-bold text-slate-900">{formatCurrency(records.garbageBill)}</p>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {notice && <p role="status" className="sticky bottom-0 bg-white p-3 font-semibold text-slate-800">{notice}</p>}
                    </div>
                )}
            </motion.div>
        </div>
    );
}
