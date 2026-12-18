import { useState } from 'react';
import { addPayment, voidPayment, paymentSummary, methods, money, today, meterText, utilities } from '../domain/billing';
import { rentDueForMonth, billForMonth, isMonth, tenantAt } from '../domain/building';

const field = 'w-full min-w-0 bg-white rounded-lg border border-slate-200 p-2 text-sm text-slate-900';
const initial = () => ({ amount: '', date: today(), method: methods[0], reference: '' });

export default function BillDetails({ unit, initialMonth, saving, commit }) {
    const [month, setMonth] = useState(initialMonth);
    const [form, setForm] = useState(initial);
    const [choice, setChoice] = useState(null);
    const [message, setMessage] = useState('');
    const saved = unit.monthlyRecords[month];
    const rent = rentDueForMonth(unit, month);
    const { payments, paid, due, status } = paymentSummary(saved, rent);
    const update = event => {
        setMessage('');
        setForm({ ...form, [event.target.name]: event.target.value });
    };

    async function save(id) {
        try {
            const bill = billForMonth(unit, month, {
                rentAmount: rent, isCustomRent: true, rentStatus: saved?.rentStatus || 'unpaid',
                elecBill: saved?.elecBill ?? 0, waterBill: saved?.waterBill ?? 0, garbageBill: saved?.garbageBill ?? 0,
            });
            const next = id ? voidPayment(bill, id) : addPayment(bill, form);
            const ok = await commit({ ...unit, monthlyRecords: { ...unit.monthlyRecords, [month]: next } });
            if (!ok) return setMessage('Could not save. Check the unit message below before retrying.');
            setChoice(null);
            setForm(initial());
            setMessage(id ? 'Payment voided. Previous version saved in history.' : 'Payment recorded.');
        } catch (err) {
            setMessage(err.message);
        }
    }

    return <fieldset disabled={saving} className="min-w-0 rounded-2xl border border-teal-100 bg-teal-50/60 p-4 text-sm space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="font-bold text-slate-900">Rent payments</h3>
            <input type="month" aria-label="Payment month" value={month} className="rounded-lg p-2 border bg-white" onChange={event => {
                setMonth(event.target.value);
                setChoice(null);
                setForm(initial());
                setMessage('');
            }}/>
        </div>
        {isMonth(month) && <>
            <p className="text-slate-600 break-words">{saved?.tenantName || tenantAt(unit, month)?.name || 'Vacant'} · {status}
                {status === 'partial' && saved?.rentStatus === 'overdue' && ' · overdue'}</p>
            <div className="flex flex-wrap justify-between gap-2 tabular-nums">
                <div>Rent<strong className="block">{money(rent)}</strong></div>
                <div>Collected<strong className="block text-teal-800">{money(paid)}</strong></div>
                <div>Outstanding<strong className="block text-amber-900">{due == null ? 'Unconfirmed' : money(due)}</strong></div>
            </div>
            {payments.map(p => <div key={p.id} className="flex flex-wrap gap-2 items-center justify-between border-t border-teal-100 pt-2">
                <div className="min-w-0 break-words"><strong>{money(p.amount)}</strong> · {p.date} · {p.method} {p.reference}</div>
                {choice === p.id ? <div className="flex gap-3">
                    <button type="button" className="font-bold text-rose-700" onClick={() => save(p.id)}>Confirm void</button>
                    <button type="button" onClick={() => setChoice(null)}>Cancel</button>
                </div> : <button type="button" className="font-semibold text-rose-700" onClick={() => setChoice(p.id)}>Void</button>}
            </div>)}
            {status === 'paid' ? <p>Rent paid in full.</p> : rent > 0 ? <>
                <p className="text-xs text-slate-600">Record rent already received. Utilities are separate. {due == null && 'Saving confirms the rent shown above.'}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-medium">
                    <label>Payment amount<input className={field} name="amount" inputMode="decimal" placeholder="₹0.00" value={form.amount} onChange={update}/></label>
                    <label>Payment date<input className={field} name="date" type="date" max={today()} value={form.date} onChange={update}/></label>
                    <label>Method<select aria-label="Method" className={field} name="method" value={form.method} onChange={update}>{methods.map(m => <option key={m}>{m}</option>)}</select></label>
                    <label>Reference (optional)<input className={field} name="reference" maxLength={60} placeholder="No bank or card details" value={form.reference} onChange={update}/></label>
                </div>
                <button type="button" disabled={Boolean(choice)} className="bg-teal-800 text-white font-semibold px-4 py-2 rounded-xl disabled:opacity-50" onClick={() => save()}>Record payment</button>
            </> : <p>Set rent in Bulk update to record payments.</p>}
            {Object.entries(utilities).map(([key, label]) => saved?.meters?.[key] &&
                <p key={key} className="text-xs">{label} · {meterText(saved.meters[key])}</p>)}
        </>}
        {message && <p role="status" className="font-semibold">{message}</p>}
    </fieldset>;
}
