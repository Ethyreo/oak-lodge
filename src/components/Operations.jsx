import { useEffect, useState } from 'react';
import { Wrench, ReceiptText } from 'lucide-react';
import { appendEntry, readLog } from '../services/buildingStore';
import { categories, priorities, stages, latestEntries, makeEntry, expenseTotal, logCSV, limitPerYear } from '../domain/operations';
import { money, today } from '../domain/billing';
import { download } from '../utils/download';

const button = 'px-3 py-2 rounded-lg font-semibold bg-slate-100 text-slate-800 disabled:opacity-40';
const primary = 'px-4 py-2 rounded-lg font-semibold bg-teal-800 text-white disabled:opacity-40';
const input = 'block mt-1 w-full min-w-0 p-2.5 border border-slate-200 rounded-xl text-sm bg-white';
const open = row => row.kind === 'Maintenance' && ['Open','In progress'].includes(row.status);

function EntryForm({ edit, setEdit, save, options, rows, busy, year, cancel }) {
    const { original, form } = edit;
    const repair = form.kind === 'Maintenance';
    const change = (field, value) => setEdit({ original, form: { ...form, [field]: value,
        ...(field === 'unitId' ? { task: '' } : {}) } });
    const bind = key => ({ className: input, value: form[key], onChange: e => change(key, e.target.value) });
    return <fieldset disabled={busy} className="bg-slate-50 rounded-xl p-4 min-w-0">
        <h3 className="font-bold">{original ? 'Edit' : 'New'} {repair ? 'repair' : 'expense'} · {year}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 my-3 gap-3">
            <label>Title<input {...bind('title')} maxLength={100}/></label>
            <label>Location<select aria-label="Location" {...bind('unitId')}>{options}</select></label>
            <label>{repair ? 'Reported date' : 'Expense date'}<input type="date" {...bind('date')} min={year+'-01-01'} max={year === today().slice(0,4) ? today() : year+'-12-31'}/></label>
            <label>{repair ? 'Priority' : 'Category'}<select aria-label={repair ? 'Priority' : 'Category'} {...bind('category')}>
                {(repair ? priorities : categories).map(value => <option key={value}>{value}</option>)}
            </select></label>
            {repair ? <>
                <label>Due date (optional)<input type="date" {...bind('due')}/></label>
                <label>Repair status<select aria-label="Repair status" {...bind('status')}>{stages.map(s => <option key={s}>{s}</option>)}</select></label>
            </> : <>
                <label>Amount paid<input {...bind('amount')} inputMode="decimal" placeholder="₹0.00"/></label>
                <label>Linked repair<select aria-label="Linked repair" {...bind('task')}>
                    <option value="">None</option>
                    {rows.filter(r => r.kind === 'Maintenance' && r.unitId === form.unitId).map(r => <option value={r.id} key={r.id}>{r.date} · {r.title}</option>)}
                </select></label>
            </>}
            <label className="sm:col-span-2">Notes (optional)<textarea {...bind('notes')} maxLength={240} placeholder="Keep banking and sensitive personal details out of notes."/></label>
        </div>
        <div className="flex gap-2">
            <button className={primary} onClick={() => save(form, original)}>{busy ? 'Saving…' : repair ? 'Save repair' : 'Save expense'}</button>
            <button className={button} onClick={cancel}>Cancel</button>
        </div>
    </fieldset>;
}

export default function Operations({ building, onExit }) {
    const [year, setYear] = useState(today().slice(0,4));
    const [attempt, setAttempt] = useState(0);
    return <section className="rounded-2xl bg-white shadow-sm p-4 sm:p-6 border border-slate-200 text-sm text-slate-800">
        <h2 className="text-xl font-bold">Maintenance &amp; expenses</h2>
        <p className="mt-1 text-slate-500 break-words">{building.name} · Repairs stay in the year reported, including unfinished work.</p>
        <AnnualLog key={year + '-' + attempt} building={building} year={year} onExit={onExit}
            changeYear={setYear} refresh={() => setAttempt(n => n+1)}/>
    </section>;
}

function AnnualLog({ building, year, onExit, changeYear, refresh }) {
    const [events, setEvents] = useState();
    const [edit, setEdit] = useState(null);
    const [busy, setBusy] = useState(false);
    const [confirm, setConfirm] = useState(null);
    const [message, setMessage] = useState('');
    const [filter, setFilter] = useState('');
    const [month, setMonth] = useState('');
    const [location, setLocation] = useState('*');
    const [query, setQuery] = useState('');
    const [page, setPage] = useState(0);
    const [typed, setTyped] = useState(year);
    const units = building.units.filter(u => !u.isPrivate);
    const now = today();
    const rows = latestEntries(events ?? []);
    const unitName = id => id ? (units.find(u => u.id === id)?.name ?? 'Unit') + ' · ' + id : 'Whole building';
    const match = rows.filter(r => (location === '*' || r.unitId === location) && (!month || r.date.slice(5,7) === month)
        && [r.title, r.notes, r.category, unitName(r.unitId)].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
    const visible = match.filter(r => !filter || r.kind === filter || r.status === filter || (filter === 'Active' && open(r)));
    const tasks = match.filter(open);
    const expenses = match.filter(r => r.kind === 'Expense' && r.status === 'Paid');
    const outstanding = tasks.filter(r => r.due && r.due < now);
    const locationOptions = <><option value="">Whole building</option>{units.map(u => <option key={u.id} value={u.id}>{unitName(u.id)}</option>)}</>;
    const locked = busy || !!edit || !!confirm;

    useEffect(() => {
        let active = true;
        readLog(building.id, year).then(data => { if (active) setEvents(data); })
            .catch(() => { if (active) setEvents(null); });
        return () => { active = false; };
    }, [building.id, year]);

    function resetFilters() {
        setPage(0); setQuery(''); setMonth(''); setFilter(''); setLocation('*');
    }
    function begin(kind, original = null, related = null) {
        const repair = kind === 'Maintenance';
        const form = original ? { ...original, amount: original.amount / 100 } : {
            kind, date: year === now.slice(0,4) ? now : year + '-01-01', due: '',
            title: related?.title || '', unitId: related?.unitId ?? (location === '*' ? '' : location),
            category: repair ? 'Normal' : 'Repairs', status: repair ? 'Open' : 'Paid',
            notes: '', amount: '', task: related?.id || '',
        };
        setEdit({ original, form });
        setMessage('');
    }
    async function persist(form, original) {
        setMessage('');
        setBusy(true);
        try {
            const entry = makeEntry(form, year, units, events, original);
            const next = await appendEntry(building.id, year, events, entry);
            setEvents(next);
            setEdit(null); setConfirm(null); resetFilters();
            setMessage(entry.kind === 'Maintenance' ? 'Repair saved.' : 'Expense saved.');
        } catch (err) {
            setMessage(err.message || 'Save failed. Check your connection.');
        } finally { setBusy(false); }
    }
    function exportRows() {
        download('oak-log-' + year + '.csv', logCSV(building.name, visible, units), 'text/csv');
    }
    return <>
        <div className="flex flex-wrap gap-2 mt-4 items-end">
            <label className="w-24">Log year<input className={input} disabled={locked} value={typed} inputMode="numeric"
                maxLength={4} onChange={e => setTyped(e.target.value)}/></label>
            <button className={button} disabled={locked || !/^[1-9]\d{3}$/.test(typed) || typed > now.slice(0,4)}
                onClick={() => typed === year ? refresh() : changeYear(typed)}>{typed === year ? 'Refresh log' : 'Open year'}</button>
            <button className={button + ' sm:ml-auto'} disabled={locked} onClick={onExit}>Back to dashboard</button>
        </div>
        {events === undefined ? <p role="status">Loading {year}…</p> : events === null ?
            <p role="alert">Cannot load the log. Check your connection and refresh.</p> : <>
            <div className="flex gap-2 flex-wrap my-4">
                <button className={primary} disabled={locked} onClick={() => begin('Maintenance')}><Wrench size={15} className="inline mr-2"/>Add repair</button>
                <button className={primary} disabled={locked} onClick={() => begin('Expense')}><ReceiptText size={15} className="inline mr-2"/>Add expense</button>
                <button className={button} disabled={locked || !visible.length} onClick={exportRows}>Export log CSV</button>
            </div>
            {edit && <EntryForm edit={edit} setEdit={setEdit} save={persist} options={locationOptions}
                rows={rows} busy={busy} year={year} cancel={() => { setEdit(null); setMessage(''); }}/>}
            {confirm && <div role="alertdialog" aria-label="Confirm expense change" className="rounded-xl p-4 bg-amber-50 space-y-2">
                <p className="break-words">{confirm.status === 'Void' ? 'Restore' : 'Void'} {confirm.title} · {money(confirm.amount/100)}? Its earlier entry stays in history.</p>
                <button className={primary} disabled={busy} onClick={() => persist({ ...confirm, amount: confirm.amount / 100, status: confirm.status === 'Void' ? 'Paid' : 'Void' }, confirm)}>Confirm change</button>
                <button className={button} disabled={busy} onClick={() => { setConfirm(null); setMessage(''); }}>Cancel</button>
            </div>}
            {message && <p className="my-3 font-semibold" role="status">{message}</p>}
            {!locked && <>
                <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 my-4">
                    <label>Unit filter<select aria-label="Unit filter" className={input} value={location} onChange={e => { setPage(0); setLocation(e.target.value); }}><option value="*">All units</option>{locationOptions}</select></label>
                    <label>Month filter<select aria-label="Month filter" className={input} value={month} onChange={e => { setPage(0); setMonth(e.target.value); }}>
                        <option value="">All of {year}</option>
                        {Array.from({length:12},(_,i) => String(i+1).padStart(2,'0')).map(v => <option value={v} key={v}>{year}-{v}</option>)}
                    </select></label>
                    <label>Show entries<select aria-label="Show entries" className={input} value={filter} onChange={e => { setPage(0); setFilter(e.target.value); }}>
                        <option value="">All entries</option>
                        {['Maintenance','Active',...stages,'Expense','Paid','Void'].map(v => <option key={v}>{v}</option>)}
                    </select></label>
                    <label>Search log<input className={input} value={query} placeholder="Title, note or category" onChange={e => { setPage(0); setQuery(e.target.value); }}/></label>
                </div>
                <div className="flex flex-wrap justify-between items-center gap-3 p-4 rounded-xl bg-teal-50">
                    <div><p className="text-xs">Active repairs</p><strong className="text-xl">{tasks.length}</strong> · {outstanding.length} overdue</div>
                    <div><p className="text-xs">Expenses paid</p><strong className="text-xl text-teal-900">{money(expenseTotal(expenses))}</strong></div>
                    <button className={button} onClick={resetFilters}>Reset filters</button>
                </div>
                <p className="my-2 text-xs text-slate-600">Totals follow unit, month and search. Show entries controls the list and export.</p>
                <div className="flex gap-2 flex-wrap text-xs">{categories.filter(c => expenses.some(e => e.category === c)).map(c =>
                    <span key={c} className="bg-slate-100 px-2 py-1 rounded-md">{c} · {money(expenseTotal(expenses.filter(e => e.category === c)))}</span>)}</div>
                <p className="text-xs text-slate-500 my-3">{visible.length} entries · {events.length} of {limitPerYear} changes used in {year}</p>
                {!visible.length && <p className="py-6 text-center">No matching entries in {year}.</p>}
                {visible.slice(page*12,page*12+12).map(row => {
                    const repair = row.kind === 'Maintenance';
                    const linked = rows.find(e => e.id === row.task);
                    const cost = expenseTotal(rows.filter(e => e.task === row.id));
                    return <article key={row.id} className="py-4 border-t border-slate-100 break-words space-y-2">
                        <p className="text-xs text-slate-600">{row.date} · {unitName(row.unitId)} · {row.category}</p>
                        <div className="flex flex-wrap gap-2 justify-between">
                            <h3 className="font-bold min-w-0">{row.title}</h3>
                            <strong className={row.status === 'Void' ? 'line-through' : 'text-teal-800'}>{repair ? 'Linked costs ' + money(cost) : money(row.amount / 100)}</strong>
                        </div>
                        <p>{row.status}{row.due && ' · Due ' + row.due}{open(row) && row.due && row.due < now && <strong className="text-rose-700"> · Overdue</strong>}</p>
                        {linked && <p>Repair · {linked.title}</p>}
                        {row.notes && <p>{row.notes}</p>}
                        <div className="flex flex-wrap gap-2">
                            {row.status !== 'Void' && <button className={button} onClick={() => begin(row.kind,row)}>Edit {repair ? 'repair' : 'expense'}</button>}
                            {repair ? <button className={button} onClick={() => begin('Expense',null,row)}>Log cost</button> :
                                <button className={button} onClick={() => { setMessage(''); setConfirm(row); }}>{row.status === 'Void' ? 'Restore expense' : 'Void expense'}</button>}
                        </div>
                        <details><summary className="text-teal-800 cursor-pointer font-semibold">Entry history</summary>
                            {events.filter(e => e.id === row.id).map((e,i) => <p className="text-xs my-2" key={i}>
                                {i+1} · {e.date} · {unitName(e.unitId)} · {e.title} · {e.status} · {e.category} · {e.due || money(e.amount / 100)} · {e.notes}
                            </p>)}
                        </details>
                    </article>;
                })}
                <div className="flex gap-2">
                    {page > 0 && <button className={button} onClick={() => setPage(page-1)}>Previous entries</button>}
                    {visible.length > (page+1)*12 && <button className={button} onClick={() => setPage(page+1)}>More entries</button>}
                </div>
            </>}
        </>}
    </>;
}
