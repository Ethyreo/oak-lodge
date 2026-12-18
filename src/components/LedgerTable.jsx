import { paymentSummary, meterText, money } from '../domain/billing';
import Receipt from './Receipt';
import { csvCell } from '../domain/building';
import React, { useState, useMemo } from 'react';
import { Download, FileText, Filter, Search } from 'lucide-react';


const LedgerTable = ({ ledgerData: data = [], onBilling, documentTitle = 'Oak Lodge' }) => {
    const ledgerData = useMemo(() => data.map(row => row.balance ? row : {
        ...row, balance: paymentSummary({ rentStatus: row.RentStatus, rentAmount: row.RentAmount }),
    }), [data]);
    // Array-based states for multi-select
    const [filterMonths, setFilterMonths] = useState([]);
    const [filterStatuses, setFilterStatuses] = useState([]);
    const [searchQuery, setSearchQuery] = useState('');

    // Dropdown UI Toggle States
    const [openDropdown, setOpenDropdown] = useState(null); // 'month' | 'status' | null

    // Extract unique months for the dropdown
    const availableMonths = useMemo(() => {
        const months = new Set(ledgerData.map(row => row.BillingMonth));
        return Array.from(months).sort().reverse();
    }, [ledgerData]);

    // Apply active filters
    const filteredData = useMemo(() => {
        return ledgerData.filter(row => {
            const matchMonth = filterMonths.length === 0 || filterMonths.includes(row.BillingMonth);
            const matchStatus = filterStatuses.length === 0 || filterStatuses.includes(row.RentStatus)
                || (row.overdue && filterStatuses.includes('overdue'));

            const searchStr = `${row.UnitName} ${row.UnitID} ${row.TenantName}`.toLowerCase();
            const matchSearch = searchQuery === '' || searchStr.includes(searchQuery.toLowerCase());

            return matchMonth && matchStatus && matchSearch;
        }).sort((a, b) => {
            // Sort by Month descending, then UnitID
            if (a.BillingMonth !== b.BillingMonth) return b.BillingMonth.localeCompare(a.BillingMonth);
            return a.UnitID.localeCompare(b.UnitID);
        });
    }, [ledgerData, filterMonths, filterStatuses, searchQuery]);

    // Calculate Totals for the footer
    const totals = useMemo(() => {
        return filteredData.reduce((acc, row) => ({
            rent: acc.rent + row.balance.paid,
            due: acc.due + (row.balance.due ?? 0),
            billed: acc.billed + (Number(row.RentAmount) || 0),
            elec: acc.elec + (Number(row.Electricity) || 0),
            water: acc.water + (Number(row.Water) || 0),
            garbage: acc.garbage + (Number(row.Garbage) || 0)
        }), { rent: 0, due: 0, billed: 0, elec: 0, water: 0, garbage: 0 });
    }, [filteredData]);

    const handleExportCSV = () => {
        if (filteredData.length === 0) return;

        const headers = ['Billing Month', 'Unit ID', 'Unit Name', 'Tenant', 'Rent Status', 'Rent Amount', 'Electricity', 'Water', 'Garbage', 'Building',
            'Rent Collected', 'Rent Outstanding', 'Installments', 'Electricity meter', 'Water meter', 'Overdue'];
        const rows = filteredData.map(r => [
            r.BillingMonth, r.UnitID, r.UnitName, r.TenantName,
            r.RentStatus, r.RentAmount, r.Electricity, r.Water, r.Garbage, documentTitle, r.balance.paid, r.balance.due,
            r.balance.payments.map(p => [p.date, p.method, p.amount, p.reference].join(" ")).join(" | "),
            meterText(r.meters?.elec), meterText(r.meters?.water), r.overdue || r.RentStatus === "overdue" ? "Yes" : "No"
        ]);

        const csvContent = [
            headers.join(','),
            ...rows.map(e => e.map(csvCell).join(','))
        ].join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        link.setAttribute('href', url);
        const fileName = `${documentTitle.replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').toLowerCase() || 'ledger'}_ledger`;
        link.setAttribute('download', `${fileName}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const handleExportPDF = async () => {
        const [{default: jsPDF}, {default: autoTable}] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
        if (filteredData.length === 0) return;

        const doc = new jsPDF('landscape');

        // Title
        doc.setFontSize(18);
        doc.text(`${documentTitle} Monthly Ledger`, 14, 22);

        // Subtitle / Filters
        doc.setFontSize(11);
        doc.setTextColor(100);

        const mStr = filterMonths.length ? filterMonths.join(', ') : 'All';
        const sStr = filterStatuses.length ? filterStatuses.join(', ') : 'All';

        doc.text(`Generated: ${new Date().toLocaleDateString()} | Months: ${mStr} | Statuses: ${sStr}`, 14, 30);

        const tableColumns = ['Month', 'Unit', 'Name', 'Tenant', 'Status', 'Rent', 'Collected', 'Due', 'Elec', 'Water', 'Garbage'];
        const tableRows = filteredData.map(r => [
            r.BillingMonth,
            r.UnitID,
            r.UnitName,
            r.TenantName,
            String(r.RentStatus || '').toUpperCase(),
            `Rs ${Number(r.RentAmount || 0).toLocaleString()}`,
            r.balance.paid.toLocaleString(), r.balance.due?.toLocaleString() ?? '-',
            `Rs ${Number(r.Electricity || 0).toLocaleString()}`,
            `Rs ${Number(r.Water || 0).toLocaleString()}`,
            `Rs ${Number(r.Garbage || 0).toLocaleString()}`
        ]);

        // Add Totals Row at the bottom
        tableRows.push([
            'TOTALS', '', '', '', '',
            totals.billed.toLocaleString(), totals.rent.toLocaleString(), totals.due.toLocaleString(),
            `Rs ${totals.elec.toLocaleString()}`,
            `Rs ${totals.water.toLocaleString()}`,
            `Rs ${totals.garbage.toLocaleString()}`
        ]);

        // Fix Vite tree-shaking failure by explicitly calling autoTable(doc, config)
        autoTable(doc, {
            head: [tableColumns],
            body: tableRows,
            startY: 35,
            theme: 'grid',
            styles: { fontSize: 8, cellPadding: 2 },
            headStyles: { fillColor: [15, 23, 42] }, // Slate 900
            alternateRowStyles: { fillColor: [248, 250, 252] }, // Slate 50
            columnStyles: {
                4: { fontStyle: 'bold' }, // Status
                5: { halign: 'right' }, // Rent
                6: { halign: 'right' }, // Elec
                7: { halign: 'right' }, // Water
                8: { halign: 'right' }  // Garbage
            },
            didParseCell: function (data) {
                // Highlight Paid vs Unpaid strictly in the Status column
                if (data.section === 'body' && data.column.index === 4) {
                    if (data.cell.raw === 'PAID') {
                        data.cell.styles.textColor = [22, 163, 74]; // Green 600
                    } else if (data.cell.raw === 'UNPAID') {
                        data.cell.styles.textColor = [220, 38, 38]; // Red 600
                    } else if (data.cell.raw === 'OVERDUE') {
                        data.cell.styles.textColor = [234, 88, 12]; // Orange 600
                    }
                }
                // Bold the Totals row
                if (data.row.index === tableRows.length - 1) {
                    data.cell.styles.fontStyle = 'bold';
                    data.cell.styles.fillColor = [241, 245, 249]; // Slate 100
                }
            }
        });

        const fileName = `${documentTitle.replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').toLowerCase() || 'ledger'}_ledger`;
        doc.save(`${fileName}.pdf`);
    };

    // Helper component for identical custom dropdowns

    return (
        <div className="w-full max-w-7xl mx-auto sm:px-6 lg:px-8 py-8 animate-in fade-in slide-in-from-bottom-4 duration-500">

            <div className="bg-white rounded-2xl shadow-sm border border-slate-200">
                {/* Header & Controls */}
                <div className="p-6 border-b border-slate-200">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div>
                            <h2 className="text-xl font-bold tracking-tight text-slate-900">Financial Ledger</h2>
                            <p className="text-sm text-slate-500 mt-1">Search and export bills. Receipts cover rent received. Unknown balances are excluded.</p>
                        </div>

                        <div className="flex items-center gap-3">
                            <button
                                onClick={handleExportCSV}
                                disabled={filteredData.length === 0}
                                className="flex items-center gap-2 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-lg transition-colors text-sm disabled:opacity-50"
                            >
                                <FileText className="w-4 h-4" />
                                Excel / CSV
                            </button>
                            <button
                                onClick={handleExportPDF}
                                disabled={filteredData.length === 0}
                                className="flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg transition-colors shadow-sm text-sm disabled:opacity-50"
                            >
                                <Download className="w-4 h-4" />
                                Export PDF
                            </button>
                        </div>
                    </div>

                    <div className="flex gap-x-6 gap-y-1 flex-wrap text-sm font-semibold mb-3 tabular-nums">
                        <span className="text-teal-800">Rent collected {money(totals.rent)}</span>
                        <span className="text-amber-900">Outstanding rent {money(totals.due)}</span>
                    </div>
                    {/* Filters Bar */}
                    <div className="mt-6 flex flex-wrap items-center gap-4">
                        <div className="relative flex-1 min-w-[200px]">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                            <input
                                type="text"
                                placeholder="Search unit, unit id, or tenant..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 transition-all font-medium"
                            />
                        </div>

                        <div className="flex flex-wrap gap-2">
                            <MultiSelectPopover
                                label="Month"
                                options={availableMonths.map(m => ({ value: m, label: window.formatMonthYear ? window.formatMonthYear(m) : m }))}
                                selected={filterMonths}
                                onChange={setFilterMonths}
                                isOpen={openDropdown === 'month'}
                                onToggle={() => setOpenDropdown(openDropdown === 'month' ? null : 'month')}
                            />

                            <MultiSelectPopover
                                label="Status"
                                options={[
                                    { value: 'paid', label: 'Paid' },
                                    { value: 'partial', label: 'Partial' },
                                    { value: 'unpaid', label: 'Unpaid' },
                                    { value: 'overdue', label: 'Overdue' },
                                    { value: 'unknown', label: 'Unknown' }
                                ]}
                                selected={filterStatuses}
                                onChange={setFilterStatuses}
                                isOpen={openDropdown === 'status'}
                                onToggle={() => setOpenDropdown(openDropdown === 'status' ? null : 'status')}
                            />
                        </div>
                    </div>
                </div>

                {/* Table View */}
                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left align-middle border-collapse">
                        <thead className="text-xs text-slate-500 bg-slate-50/80 border-b border-slate-200 sticky top-0 uppercase tracking-wider font-semibold">
                            <tr>
                                <th className="px-6 py-4 whitespace-nowrap">Month</th>
                                <th className="px-6 py-4 whitespace-nowrap">Unit</th>
                                <th className="px-6 py-4">Tenant</th>
                                <th className="px-6 py-4 whitespace-nowrap">Status</th>
                                <th className="px-6 py-4 text-right whitespace-nowrap">Rent</th>
                                <th className="px-6 py-4 text-right whitespace-nowrap">Electric</th>
                                <th className="px-6 py-4 text-right whitespace-nowrap">Water</th>
                                <th className="px-6 py-4 text-right whitespace-nowrap">Garbage</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                            {filteredData.length === 0 ? (
                                <tr>
                                    <td colSpan="8" className="px-6 py-12 text-center text-slate-500">
                                        No ledger records match the current filters.
                                    </td>
                                </tr>
                            ) : (
                                filteredData.map((row, idx) => (
                                    <tr key={`${row.BillingMonth}_${row.UnitID}_${idx}`} className="hover:bg-slate-50/50 transition-colors group">
                                        <td className="px-6 py-4 whitespace-nowrap text-slate-500 font-medium">
                                            {window.formatMonthYear ? window.formatMonthYear(row.BillingMonth) : row.BillingMonth}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <div className="font-semibold text-slate-900">{row.UnitID}</div>
                                            <div className="text-xs text-slate-500 mt-0.5 max-w-[120px] truncate">{row.UnitName}</div>
                                        </td>
                                        <td className="px-6 py-4">
                                            <div className="font-medium text-slate-900 max-w-[160px] truncate">{row.TenantName}</div>
                                            {onBilling && <button type="button" className="text-teal-800 block font-semibold underline mt-2" onClick={() => onBilling(row)}>Payments</button>}
                                            <Receipt row={row} building={documentTitle} />
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <span className={`inline-flex items-center px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-widest ${row.RentStatus === 'paid' ? 'bg-green-50 text-green-700 border border-green-200/50' :
                                                row.RentStatus === 'overdue' ? 'bg-orange-50 text-orange-700 border border-orange-200/50' :
                                                    row.RentStatus === 'partial' ? 'bg-amber-50 text-amber-800' :
                                                    row.RentStatus === 'unknown' ? 'bg-slate-50 text-slate-600 border border-slate-200' :
                                                    'bg-red-50 text-red-700 border border-red-200/50'
                                                }`}>
                                                {row.RentStatus}{row.RentStatus === 'partial' && row.overdue && ' · overdue'}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 text-right font-medium text-slate-900 whitespace-nowrap">
                                            {money(row.RentAmount)}
                                            {row.balance.due != null && <div className="text-xs font-medium">
                                                <div className="text-teal-800">Paid {money(row.balance.paid)}</div>
                                                <div className="text-amber-900">Due {money(row.balance.due)}</div>
                                            </div>}
                                        </td>
                                        <td className="px-6 py-4 text-right text-slate-600 whitespace-nowrap">
                                            ₹{Number(row.Electricity).toLocaleString()}
                                        </td>
                                        <td className="px-6 py-4 text-right text-slate-600 whitespace-nowrap">
                                            ₹{Number(row.Water).toLocaleString()}
                                        </td>
                                        <td className="px-6 py-4 text-right text-slate-600 whitespace-nowrap">
                                            ₹{Number(row.Garbage).toLocaleString()}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                        {/* Table Footer - Totals Sticky */}
                        {filteredData.length > 0 && (
                            <tfoot className="bg-slate-50 font-bold text-slate-900 border-t-2 border-slate-200">
                                <tr>
                                    <td colSpan="4" className="px-6 py-4 text-right uppercase tracking-wider text-xs text-slate-500">
                                        Paid rent · All utilities
                                    </td>
                                    <td className="px-6 py-4 text-right whitespace-nowrap text-emerald-600">
                                        ₹{totals.rent.toLocaleString()}
                                    </td>
                                    <td className="px-6 py-4 text-right whitespace-nowrap">
                                        ₹{totals.elec.toLocaleString()}
                                    </td>
                                    <td className="px-6 py-4 text-right whitespace-nowrap">
                                        ₹{totals.water.toLocaleString()}
                                    </td>
                                    <td className="px-6 py-4 text-right whitespace-nowrap">
                                        ₹{totals.garbage.toLocaleString()}
                                    </td>
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
            </div>

        </div>
    );
};

export default LedgerTable;

    const MultiSelectPopover = ({ label, options, selected, onChange, isOpen, onToggle }) => {
        const toggleOption = (optValue) => {
            if (selected.includes(optValue)) {
                onChange(selected.filter(val => val !== optValue));
            } else {
                onChange([...selected, optValue]);
            }
        };

        const displayLabel = selected.length === 0
            ? `All ${label === 'Status' ? 'statuses' : 'months'}`
            : selected.length === 1
                ? (window.formatMonthYear && label === 'Month' ? window.formatMonthYear(selected[0]) : selected[0])
                : `${selected.length} Selected`;

        return (
            <div className="relative">
                <button
                    onClick={onToggle}
                    className="flex items-center gap-2 px-4 py-2 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg text-sm text-slate-700 font-medium transition-colors shadow-sm min-w-[110px] justify-between"
                >
                    <div className="flex items-center gap-2">
                        <Filter className="w-3.5 h-3.5 text-slate-400" />
                        <span className="capitalize">{displayLabel}</span>
                    </div>
                </button>

                {isOpen && (
                    <>
                        {/* Invisible Backdrop to catch outside clicks */}
                        <div className="fixed inset-0 z-40" onClick={onToggle}></div>

                        <div className="absolute top-full left-0 mt-2 w-[165px] bg-white border border-slate-200 shadow-xl rounded-xl z-50 overflow-hidden py-1">
                            <div className="px-3 py-2 border-b border-slate-100 flex justify-between items-center">
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{label}s Filter</span>
                                {selected.length > 0 && (
                                    <button
                                        onClick={() => onChange([])}
                                        className="text-[10px] font-bold text-blue-600 hover:text-blue-800"
                                    >
                                        Clear
                                    </button>
                                )}
                            </div>
                            <div className="max-h-[280px] overflow-y-auto p-2 space-y-1">
                                {options.map(opt => {
                                    const isSelected = selected.includes(opt.value);
                                    return (
                                        <label key={opt.value} className="flex items-center gap-3 px-2 py-1.5 hover:bg-slate-50 rounded-lg cursor-pointer group">
                                            <input
                                                type="checkbox"
                                                checked={isSelected}
                                                onChange={() => toggleOption(opt.value)}
                                                className="w-4 h-4 text-slate-900 rounded border-slate-300 focus:ring-slate-500 cursor-pointer"
                                            />
                                            <span className={`text-sm ${isSelected ? 'font-bold text-slate-900' : 'font-medium text-slate-600 group-hover:text-slate-900'} capitalize`}>
                                                {opt.label}
                                            </span>
                                        </label>
                                    );
                                })}
                            </div>
                        </div>
                    </>
                )}
            </div>
        );
    };
