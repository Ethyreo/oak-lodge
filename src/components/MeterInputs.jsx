import { utilities, meterCharge, money } from '../domain/billing';
import { addMonths } from '../utils/rentUtils';

export default function MeterInputs({ unit, draft, month, change }) {
    const previousMonth = unit.monthlyRecords[addMonths(month, -1)];
    return <div className="col-span-full space-y-2 pb-3 border-b border-slate-100 text-xs">
        {Object.entries(utilities).map(([key, name]) => {
            const meter = draft.meters[key];
            const last = previousMonth?.meters?.[key];
            const title = name + ' meter ' + unit.id;
            const update = patch => change(key, { ...meter, ...patch });
            let preview, error;
            if (meter) {
                try { preview = meterCharge(meter); } catch (err) { error = err.message; }
            }
            return <div key={key} className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 w-36 font-semibold text-slate-700">
                    <input type="checkbox" aria-label={title} checked={Boolean(meter)}
                        disabled={key === 'water' && draft.includesUtilities}
                        onChange={() => change(key, meter ? null : {
                            previous: last?.current ?? '', current: '', rate: last?.rate ?? '', replacement: false,
                        })}/>
                    {name} meter
                </label>
                {meter && <>
                    {['previous', 'current', 'rate'].map(field => <label key={field} className="font-medium">
                        {field === 'rate' ? '₹ / unit' : field === 'current' ? 'Current' : meter.replacement ? 'Opening' : 'Previous'}
                        <input aria-label={title + ' ' + field} inputMode="decimal"
                            className="block w-24 rounded-lg border border-slate-200 p-2 mt-1"
                            value={meter[field]} onChange={e => update({ [field]: e.target.value })}/>
                    </label>)}
                    <label className="flex items-center gap-2">
                        <input type="checkbox" checked={meter.replacement}
                            aria-label={title + ' replacement'} onChange={e => update({
                                replacement: e.target.checked, previous: e.target.checked ? '' : last?.current ?? '', current: '',
                            })}/>
                        New meter
                    </label>
                    <div className="max-w-48" aria-live="polite">
                        {error ? <span className="text-rose-700">{error}</span> :
                            <strong className="text-teal-800">{preview.usage} × {money(preview.rate)} = {money(preview.charge)}</strong>}
                        {meter.replacement ? <p>New meter only. For split usage, enter a manual charge.</p> :
                            last && Number(meter.previous) !== last.current && <p>Prior month ended at {last.current}.</p>}
                    </div>
                </>}
            </div>;
        })}
    </div>;
}
