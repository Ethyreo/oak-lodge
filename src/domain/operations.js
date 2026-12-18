import { isMonth, csvCell } from './building.js';
import { addMonths } from '../utils/rentUtils.js';
import { paise, validMoney, today } from './billing.js';

export const categories = ['Repairs', 'Cleaning', 'Utilities', 'Supplies', 'Taxes', 'Insurance', 'Other'];
export const stages = ['Open', 'In progress', 'Done', 'Cancelled'];
export const priorities = ['Normal', 'Urgent'];
export const limitPerYear = 500;

export function renewals(units, month, horizon = 3) {
    const cutoff = addMonths(month, horizon);
    return units.flatMap(unit => {
        if (unit.isPrivate) return [];
        const cycles = unit.rentCycles || unit.rentHistory || [];
        const record = cycles.at(-1);
        if (!record || !isMonth(record.endMonth) || record.endMonth > cutoff) return [];
        return [{ unit, record, overdue: record.endMonth < month }];
    }).sort((a,b) => a.record.endMonth.localeCompare(b.record.endMonth) || a.unit.id.localeCompare(b.unit.id));
}

const escapeText = s => String(s).replaceAll('\\','\\\\').replace(/\r\n?|\n/g,'\\n').replace(/[,;]/g,'\\$&');
function fold(line) {
    let bytes = 0, text = '';
    const encoder = new TextEncoder();
    for (const letter of line) {
        const size = encoder.encode(letter).length;
        if (bytes + size > 75) { text += '\r\n '; bytes = 1; }
        text += letter;
        bytes += size;
    }
    return text;
}

export function renewalCalendar(building, rows) {
    const stamp = new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
    const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Oak Lodge//Rent renewals//EN','CALSCALE:GREGORIAN'];
    for (const { unit, record } of rows) {
        const [y,m] = record.endMonth.split('-').map(Number);
        const end = new Date(Date.UTC(y,m,0)).toISOString().slice(0,10).replaceAll('-','');
        const id = encodeURIComponent(JSON.stringify([building.name, unit.id, record.endMonth]));
        lines.push('BEGIN:VEVENT','UID:'+id+'@oak-lodge.local','DTSTAMP:'+stamp,'DTSTART;VALUE=DATE:'+end,
            'SUMMARY:'+escapeText('Review rent renewal · '+building.name+' · '+unit.name+' ('+unit.id+')'),
            'CLASS:PRIVATE','BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:-P7D','DESCRIPTION:Review rent renewal',
            'END:VALARM','END:VEVENT');
    }
    return [...lines,'END:VCALENDAR',''].map(fold).join('\r\n');
}

export function validDay(date) {
    return typeof date === 'string' && /^[1-9]\d{3}-\d\d-\d\d$/.test(date)
        && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date;
}

export function latestEntries(events) {
    return [...new Map(events.map(event => [event.id, event])).values()]
        .sort((a,b) => b.date.localeCompare(a.date));
}

export function makeEntry(input, year, units, events, original = null) {
    if (events.length >= limitPerYear) throw new Error('This year has reached its 500-change limit. Export a copy and contact support.');
    const { kind, date, unitId, status, category } = input;
    const title = String(input.title ?? '').trim();
    const notes = String(input.notes ?? '').trim();
    if (!['Expense','Maintenance'].includes(kind) || (original && original.kind !== kind)) throw new Error('Check the record type.');
    if (unitId !== '' && !units.some(u => !u.isPrivate && u.id === unitId)) throw new Error('Choose a unit in this building.');
    if (!title || title.length > 100 || notes.length > 240) throw new Error('Enter a title up to 100 characters and notes up to 240.');
    if (!validDay(date) || date.slice(0,4) !== year || date > today()) throw new Error('Use a date in the selected year up to today.');
    const row = { kind, date, title, unitId, notes, category, status, amount: 0, due: '', task: '' };
    const current = latestEntries(events);
    if (original && current.find(e => e.id === original.id) !== original) throw new Error('Reload the latest entry before editing.');
    if (kind === 'Maintenance') {
        if (!stages.includes(status) || !priorities.includes(category)) throw new Error('Choose a status and priority.');
        if (input.due && (!validDay(input.due) || input.due < date)) throw new Error('Due date cannot precede the reported date.');
        if (original && original.unitId !== unitId && current.some(e => e.task === original.id))
            throw new Error('This repair has linked expenses. Keep its original unit.');
        row.due = input.due || '';
    } else {
        if (!categories.includes(category) || !['Paid','Void'].includes(status)) throw new Error('Check the expense category and status.');
        if (!validMoney(input.amount) || Number(input.amount) <= 0) throw new Error('Enter a positive amount with up to two decimals.');
        row.amount = paise(input.amount);
        row.task = input.task || '';
        if (row.task && !current.some(e => e.kind === 'Maintenance' && e.id === row.task && e.unitId === unitId))
            throw new Error('Choose a repair for this unit and year.');
        if (status === 'Paid' && current.some(e => e.kind === 'Expense' && e.status === 'Paid' && e.id !== original?.id
            && e.date === date && e.unitId === unitId && e.amount === row.amount && e.title.toLowerCase() === title.toLowerCase()
            && e.notes === notes)) throw new Error('Duplicate expense. Add a distinct note for a separate purchase.');
    }
    if (original && Object.keys(row).every(k => row[k] === original[k])) throw new Error('Nothing changed.');
    return { ...row, id: original?.id || crypto.randomUUID() };
}

export function expenseTotal(rows) {
    return rows.reduce((sum, e) => sum + (e.kind === 'Expense' && e.status === 'Paid' ? e.amount : 0), 0) / 100;
}

export function logCSV(name, entries, units) {
    const header = ['Building','Unit ID','Unit','Type','Date','Title','Priority or category','Status','Due','Expense INR','Notes','ID','Repair ID'];
    const rows = entries.map(e => [name,e.unitId,e.unitId ? units.find(u => u.id === e.unitId)?.name : 'Building',
        e.kind,e.date,e.title,e.category,e.status,e.due,e.kind === 'Expense' ? (e.amount / 100).toFixed(2) : '',e.notes,e.id,e.task]);
    return [header,...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
}
