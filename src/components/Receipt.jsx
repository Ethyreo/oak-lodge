import { createPortal } from 'react-dom';
import { useState } from 'react';

export default function Receipt({ row, building }) {
    const [open, setOpen] = useState(false);
    if (row.RentStatus !== 'paid' || !row.hasTenant || !row.hasSavedAmount) return null;
    return <>
        <button className="block mt-2 font-semibold text-blue-700 underline" onClick={()=>setOpen(true)}>Receipt</button>
        {open && createPortal(<div className="fixed inset-0 z-50 bg-slate-900/50 grid place-items-center p-4 whitespace-normal" role="dialog" aria-modal="true" aria-label="Rent receipt">
            <article className="receipt bg-white p-7 rounded-2xl max-w-lg w-full text-slate-900 break-words">
                <h2 className="text-2xl font-bold mb-2">Rent receipt</h2>
                <p>{building} · {row.UnitName} ({row.UnitID})</p>
                <p className="mt-6">Received from <strong>{row.TenantName}</strong> for {row.BillingMonth}</p>
                <p className="my-4 text-2xl font-bold">₹{row.RentAmount.toLocaleString('en-IN')} paid</p>
                <p>Rent only. Utility charges are excluded.</p>
                <p className="mt-4">Issued {new Date().toLocaleDateString('en-IN')} · Ref {row.BillingMonth}_{row.UnitID}</p>
                <footer className="mt-6 flex gap-4 print:hidden">
                    <button className="bg-slate-900 rounded-xl px-4 py-2 text-white" onClick={()=>window.print()}>Print or save PDF</button>
                    <button onClick={()=>setOpen(false)}>Close receipt</button>
                </footer>
            </article>
        </div>, document.body)}
    </>;
}
