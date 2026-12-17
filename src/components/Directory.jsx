import { useState } from 'react';
import { getCurrentBillingMonth } from '../utils/dateUtils';

export default function Directory({ units, onSelect }) {
    const [search, setSearch] = useState('');
    const month = getCurrentBillingMonth();
    const stays = units.filter(unit => !unit.isPrivate).flatMap(unit =>
        unit.tenants.map(stay => ({ unit, stay }))
    ).filter(({unit, stay}) => [unit.name, unit.floorName, stay.name, stay.phone]
        .some(value => value.toLowerCase().includes(search.trim().toLowerCase())))
        .sort((a,b) => b.stay.joinMonth.localeCompare(a.stay.joinMonth));
    return <section className="rounded-3xl border border-slate-200 bg-white p-6">
        <h3 className="text-xl font-bold">Tenant directory</h3>
        <input className="my-4 w-full rounded-xl border border-slate-200 p-3" aria-label="Find tenant"
            placeholder="Search by name, phone, unit or floor" value={search} onChange={e=>setSearch(e.target.value)} />
        {!stays.length && <p>No matching stays. Add tenants from a unit or Bulk update.</p>}
        {stays.map(({unit,stay}) => <button key={unit.id + '/' + stay.id} onClick={()=>onSelect(unit.id)}
            className="w-full flex flex-wrap justify-between gap-2 border-t border-slate-100 py-4 text-left text-sm hover:bg-slate-50">
            <span><strong>{stay.name}</strong> · {stay.phone || 'No phone'}<br/>{unit.floorName} · {unit.name}</span>
            <span>{stay.joinMonth} – {stay.leaveMonth || 'Open'}<br/>
                {stay.joinMonth > month ? 'Upcoming' : stay.leaveMonth && stay.leaveMonth < month ? 'Former' : 'Current'}</span>
        </button>)}
    </section>;
}
