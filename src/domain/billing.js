export const methods = ['Cash', 'UPI', 'Bank transfer', 'Cheque', 'Other'];
export const utilities = { elec: 'Electricity', water: 'Water' };

export function today() {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function validMoney(value) {
    return (typeof value === 'number' || typeof value === 'string')
        && /^\d+(?:\.\d{1,2})?$/.test(String(value)) && Number(value) <= 100000000;
}

export const paise = value => Math.round(Number(value) * 100);
export const money = value => '₹' + Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 });

// Reject unreadable nested data before an editor can overwrite it.
export function checkBilling(record) {
    if (record.payments != null) {
        const list = record.payments;
        if (!Array.isArray(list) || list.length > 24 || list.some(p => !p || typeof p.id !== 'string'
            || !p.id || !validMoney(p.amount) || !Number(p.amount) || typeof p.date !== 'string'
            || !methods.includes(p.method) || typeof p.reference !== 'string' || p.reference.length > 60)
            || new Set(list.map(p => p.id)).size !== list.length
            || (list.length && (!validMoney(record.rentAmount) || paymentSummary(record).due < 0))) {
            throw new Error('Invalid payment history. No records were changed.');
        }
    }
    if (record.meters != null) {
        if (typeof record.meters !== 'object' || Array.isArray(record.meters)) throw new Error('Invalid meter history.');
        for (const [key, meter] of Object.entries(record.meters)) {
            if (!Object.hasOwn(utilities, key) || !meter || meterCharge(meter).charge !== record[key + 'Bill']
                || !validMoney(meter.charge) || typeof meter.usage !== 'number') {
                throw new Error('Check the saved meter calculation. No records were changed.');
            }
        }
    }
}

export function paymentSummary(record = {}, rent = record.rentAmount ?? 0) {
    const billed = paise(rent);
    const payments = Array.isArray(record.payments) ? record.payments : [];
    const status = record.rentStatus || 'unknown';
    const paid = payments.length ? payments.reduce((sum, p) => sum + paise(p.amount), 0)
        : status === 'paid' ? billed : 0;
    const known = payments.length || ['paid', 'unpaid', 'overdue'].includes(status);
    return {
        payments, paid: paid / 100, due: known ? (billed - paid) / 100 : null,
        status: payments.length ? (paid === billed ? 'paid' : 'partial') : status,
    };
}

function withPayments(record, payments) {
    const next = { ...record, payments, rentStatus: record.paymentBaseStatus || 'unpaid' };
    if (!payments.length) {
        delete next.payments;
        delete next.paymentBaseStatus;
    } else if (paymentSummary(next).due === 0) next.rentStatus = 'paid';
    return next;
}

export function addPayment(record, input) {
    const { payments, status, paid } = paymentSummary(record);
    const { date, method, amount } = input;
    const reference = String(input.reference ?? '').trim();
    if (!validMoney(record.rentAmount) || !Number(record.rentAmount)) throw new Error('Save a positive rent first.');
    if (status === 'paid') throw new Error('This rent is already paid.');
    if (!validMoney(amount) || !Number(amount)) throw new Error('Enter a positive payment with up to two decimal places.');
    if (paise(amount) + paise(paid) > paise(record.rentAmount)) throw new Error('Payment exceeds the remaining rent.');
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
        || new Date(date).toISOString().slice(0, 10) !== date || date > today()) throw new Error('Select a valid payment date up to today.');
    if (!methods.includes(method) || reference.length > 60) throw new Error('Check the method and reference.');
    if (payments.length >= 24) throw new Error('This month already has 24 payments.');
    if (payments.some(p => reference ? p.reference?.toLowerCase() === reference.toLowerCase()
        : !p.reference && p.date === date && p.method === method && paise(p.amount) === paise(amount))) {
        throw new Error('Duplicate payment. Use a distinct reference for a separate transfer.');
    }
    const paymentBaseStatus = record.paymentBaseStatus || (status === 'overdue' ? 'overdue' : 'unpaid');
    return withPayments({ ...record, paymentBaseStatus }, [...payments, {
        id: crypto.randomUUID(), amount: Number(amount), date, method, reference,
    }]);
}

export function voidPayment(record, id) {
    const { payments } = paymentSummary(record);
    if (!payments.some(p => p.id === id)) throw new Error('Payment already removed.');
    return withPayments(record, payments.filter(p => p.id !== id));
}

// Thousandths of a unit times paise per unit. Round once, half up.
export function meterCharge({ previous, current, rate, replacement = false }) {
    const reading = value => {
        if (!/^\d+(?:\.\d{1,3})?$/.test(String(value)) || Number(value) > 100000000)
            throw new Error('Enter readings from 0 to 100,000,000 with up to three decimals.');
        return Math.round(Number(value) * 1000);
    };
    const delta = reading(current) - reading(previous);
    if (delta < 0) throw new Error('Current reading is lower. For a replacement, enter the new opening reading.');
    if (!validMoney(rate)) throw new Error('Enter a non-negative rate with up to two decimals.');
    const charge = Number((BigInt(delta) * BigInt(paise(rate)) + 500n) / 1000n) / 100;
    if (!validMoney(charge)) throw new Error('Calculated charge exceeds 100,000,000.');
    return { previous: Number(previous), current: Number(current), rate: Number(rate),
        replacement: Boolean(replacement), usage: delta / 1000, charge };
}

export function applyMeters(record, meters) {
    const next = { ...record, meters: {} };
    for (const key of Object.keys(utilities)) {
        if (!meters?.[key]) continue;
        const meter = meterCharge(meters[key]);
        next.meters[key] = meter;
        next[key + 'Bill'] = meter.charge;
    }
    if (!Object.keys(next.meters).length) delete next.meters;
    return next;
}

export function meterText(meter) {
    return meter ? (meter.replacement ? 'New meter ' : '') + meter.previous + ' to ' + meter.current
        + ' (' + meter.usage + ' x ' + meter.rate + ' = ' + meter.charge + ')' : '';
}
