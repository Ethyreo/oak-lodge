import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { renewals, renewalCalendar } from '../domain/operations';
import { getCurrentBillingMonth } from '../utils/dateUtils';
import { download } from '../utils/download';
import { money } from '../domain/billing';

export default function RentAlert({ onSelectUnit, building }) {
    const month = getCurrentBillingMonth();
    const [horizon, setHorizon] = useState(3);
    const units = building?.floors?.flatMap(floor => floor.units) ?? [];
    const rows = renewals(units, month, horizon);
    const soon = renewals(units, month, 1);
    const upcoming = rows.filter(r => !r.overdue);
    return <details className="mb-4 rounded-2xl border border-slate-200 bg-white text-sm">
        <summary className="cursor-pointer p-4 font-bold text-slate-800">
            <CalendarDays size={18} className="inline mx-2 text-teal-700"/>
            Renewal reminders
            <span className={soon.length ? 'ml-2 text-amber-800' : 'ml-2 text-slate-500'}>
                {soon.filter(r => r.overdue).length} past end · {soon.filter(r => !r.overdue).length} ending this or next month
            </span>
        </summary>
        <div className="px-4 pb-4 space-y-3">
            <p className="text-slate-600">Review the last fixed rent period for each unit. Add the next rent record to renew. Running rates have no end date.</p>
            <div className="flex flex-wrap gap-2 items-center justify-between">
                <select aria-label="Renewal window" className="bg-slate-50 border rounded-lg p-2" value={horizon} onChange={e => setHorizon(Number(e.target.value))}>
                    {[0,1,3,6,12].map(n => <option value={n} key={n}>{n ? 'Through the next ' + n + (n === 1 ? ' month' : ' months') : 'Through this month'}</option>)}
                </select>
                <button className="rounded-lg bg-teal-800 text-white font-semibold p-2 disabled:opacity-40"
                    disabled={!upcoming.length}
                    onClick={() => download('renewals.ics', renewalCalendar(building, upcoming), 'text/calendar')}>
                    Download calendar
                </button>
            </div>
            <p className="text-xs text-slate-500">Import the file into your calendar for upcoming month-end dates with a seven-day reminder. Calendar settings apply. Downloads do not sync.</p>
            {!rows.length && <p>No renewals need review in this period.</p>}
            {rows.map(({unit, record, overdue}) => <div key={unit.id} className="border-t border-slate-100 pt-3 flex flex-wrap items-center gap-2 justify-between">
                <div className="min-w-0 break-words"><strong>{unit.name} · {unit.id}</strong> · {money(record.amount)}
                    <p className={overdue ? 'text-rose-700' : 'text-slate-600'}>{overdue ? 'Ended' : 'Ends'} {record.endMonth}</p>
                </div>
                <button className="font-semibold rounded-lg bg-teal-50 px-3 py-2 text-teal-800" onClick={() => onSelectUnit(unit)}>Review renewal</button>
            </div>)}
        </div>
    </details>;
}
