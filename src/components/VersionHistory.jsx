import { paymentSummary, money, meterText } from '../domain/billing';
import { useState } from 'react';
import { historyPage } from '../services/buildingStore';

export default function VersionHistory({ buildingId, unit, disabled, onRestore }) {
    const [page, setPage] = useState(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [choice, setChoice] = useState(null);

    async function load(cursor) {
        setBusy(true);
        setError('');
        setChoice(null);
        try {
            setPage(await historyPage(buildingId, unit.id, cursor, unit.original));
        } catch {
            setError('Could not verify this history. Reload the building and try again. If this continues, contact support.');
        } finally { setBusy(false); }
    }

    const button = 'font-semibold text-teal-800 text-sm px-3 py-2 rounded-lg bg-teal-50 disabled:opacity-50';
    return <section className="bg-white rounded-2xl border border-slate-200 p-4">
        <div className="flex items-center justify-between gap-3">
            <h3 className="font-bold text-slate-800">Unit history</h3>
            <button type="button" disabled={busy || disabled} className={button}
                onClick={() => page ? setPage(null) : load(null)}>{page ? 'Close history' : 'View history'}</button>
        </div>
        <p className="text-xs text-slate-500 mt-2">Review earlier stays, rates and bills before restoring the whole unit.</p>
        {error && <p role="alert">{error}</p>}
        {page && <div className="mt-3 space-y-2">
            {page.rows.length === 0 && <p>No earlier versions on this page.</p>}
            {page.rows.map(row => <div key={row.id} className="border-t border-slate-200 py-3 text-sm space-y-2">
                <p className="font-semibold">{row.unit.name} · Before {row.when}</p>
                <p>{row.unit.tenants.length} stays · {Object.keys(row.unit.monthlyRecords).length} saved bills · {row.unit.rentCycles.length} rates</p>
                <details><summary className="cursor-pointer">Review version</summary>
                    <p>{row.unit.floorName} · {row.unit.type} · {row.unit.contact}</p>
                    {row.unit.tenants.map(t => <p key={t.id}>{t.name} · {t.joinMonth} to {t.leaveMonth || 'present'}</p>)}
                    {row.unit.rentCycles.map(r => <p key={r.startMonth}>{r.startMonth} · ₹{r.amount}</p>)}
                    {Object.entries(row.unit.monthlyRecords).sort().map(([m,r]) => {
                        const balance = paymentSummary(r);
                        return <div key={m} className="break-words">
                            <p>{m} · {r.tenantName} · Rent {r.rentAmount ?? 'unknown'} · {balance.status} · Collected {money(balance.paid)} · Due {balance.due == null ? 'unknown' : money(balance.due)}</p>
                            {balance.payments.map(p => <p key={p.id}>{p.date} · {p.method} · {p.reference} · {money(p.amount)}</p>)}
                            <p>Utilities {money(r.elecBill+r.waterBill+r.garbageBill)} · Electricity {meterText(r.meters?.elec)} · Water {meterText(r.meters?.water)}</p>
                        </div>;
                    })}
                </details>
                {choice === row.id ? <>
                    <p role="alert">Replace the entire unit with this version, including all payments and readings? Later changes will stay in history.</p>
                    <button type="button" className={button} disabled={disabled || busy} onClick={async () => {
                        if (await onRestore({ ...row.unit, original: unit.original })) {
                            setPage(null);
                            setChoice(null);
                        }
                    }}>Confirm restore</button>
                    <button type="button" disabled={disabled} className="p-2" onClick={() => setChoice(null)}>Cancel</button>
                </> : <button type="button" className={button} disabled={disabled || busy} onClick={() => setChoice(row.id)}>Restore version</button>}
            </div>)}
            {page.cursor && <button type="button" disabled={busy} className={button} onClick={() => load(page.cursor)}>Older versions</button>}
            <button type="button" disabled={busy} className={button} onClick={() => load(null)}>Latest versions</button>
        </div>}
    </section>;
}
