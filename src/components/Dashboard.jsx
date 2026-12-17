import React, { useMemo } from 'react';
import MetricCard from './MetricCard';
import { IndianRupee, Zap, Droplet, TrendingUp } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useFilters } from '../context/FilterContext';
import { getCurrentRentAmount, monthOverMonthPercent } from '../utils/rentUtils';
import { getCurrentBillingMonth } from '../utils/dateUtils';

function previousMonth(month) {
    const [year, monthNumber] = month.split('-').map(Number);
    const date = new Date(Date.UTC(year, monthNumber - 2, 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function rentComparison(current, previous) {
    const percent = monthOverMonthPercent(current, previous);
    if (percent == null) return { subtext: 'No earlier rent to compare' };
    const rounded = Math.round(percent);
    if (rounded === 0) return { subtext: 'Same as last month' };
    return {
        subtext: 'Compared with last month',
        trend: rounded > 0 ? 'up' : 'down',
        trendValue: `${rounded > 0 ? '+' : ''}${rounded}%`,
    };
}

export default function Dashboard({ building }) {
    const source = building;
    const { filters } = useFilters();
    // Current System Billing Period
    const currentMonth = getCurrentBillingMonth();

    // Calculate Aggregates based on filters
    const metrics = useMemo(() => {
        let totalRent = 0;
        let totalElec = 0;
        let totalWater = 0;
        let overdueCount = 0;
        let rentCollected = 0;
        let rentDue = 0;
        let previousRent = 0;
        const priorMonth = previousMonth(currentMonth);
        const floorMap = new Map();

        const utilityTrendMap = {};

        (source?.floors || []).forEach(floor => {
            if (filters.floor?.length > 0 && !filters.floor.includes(floor.level.toString())) return;

            floor.units.forEach(unit => {
                if (unit.isPrivate) return;
                if (filters.unit?.length > 0 && !filters.unit.includes(unit.id)) return;
                if (filters.elec?.length > 0 && !filters.elec.includes(unit.elecUnit)) return;
                if (filters.water?.length > 0 && !filters.water.includes(unit.waterConn)) return;

                // Only process current month for KPI tops
                const currentRecords = unit.monthlyRecords?.[currentMonth] || {};
                const rentAmount = getCurrentRentAmount(unit, currentMonth);
                previousRent += getCurrentRentAmount(unit, priorMonth);

                totalRent += rentAmount;

                const floorKey = floor.level.toString();
                if (!floorMap.has(floorKey)) {
                    floorMap.set(floorKey, { floor: floor.name || `Floor ${floor.level}`, rent: 0, electricity: 0 });
                }
                const floorRow = floorMap.get(floorKey);
                floorRow.rent += rentAmount;
                floorRow.electricity += currentRecords.elecBill || 0;

                if (currentRecords.rentStatus === 'paid') {
                    rentCollected += rentAmount;
                } else if (currentRecords.rentStatus === 'unpaid' || currentRecords.rentStatus === 'overdue') {
                    rentDue += rentAmount;
                }

                totalElec += currentRecords.elecBill || 0;
                totalWater += currentRecords.waterBill || 0;
                if (currentRecords.rentStatus === 'overdue') overdueCount++;

                // Process historical records for the graph
                if (unit.monthlyRecords) {
                    Object.entries(unit.monthlyRecords).forEach(([mKey, data]) => {
                        if (mKey <= currentMonth) {
                            utilityTrendMap[mKey] ??= {month: mKey, elecTotal: 0, waterTotal: 0};
                            utilityTrendMap[mKey].elecTotal += Number(data.elecBill) || 0;
                            utilityTrendMap[mKey].waterTotal += Number(data.waterBill) || 0;
                        }
                    });
                }
            });
        });

        const runRate = totalRent * 12;

        // Convert map to sorted array
        const trendData = Object.values(utilityTrendMap).sort((a, b) => a.month.localeCompare(b.month));

        const floorData = [...floorMap.values()];
        const comparison = rentComparison(totalRent, previousRent);

        return { totalRent, totalElec, totalWater, runRate, overdueCount, rentCollected, rentDue, trendData, floorData, comparison };
    }, [filters, currentMonth, source]);

    const formatIN = (num) => new Intl.NumberFormat('en-IN', {
        style: 'currency', currency: 'INR', maximumFractionDigits: 0
    }).format(num);

    const formatShortIN = (num) => {
        if (num >= 100000) return `₹${(num / 100000).toFixed(1)}L`;
        if (num >= 1000) return `₹${(num / 1000).toFixed(1)}K`;
        return `₹${num}`;
    };

    if (!source?.floors) return null;

    return (
        <div className="mb-10 space-y-6">
            {/* Top Level Metric Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
                <MetricCard
                    title="Expected Monthly Rent"
                    value={formatIN(metrics.totalRent)}
                    icon={IndianRupee}
                    trend={metrics.comparison.trend}
                    trendValue={metrics.comparison.trendValue}
                    subtext={metrics.overdueCount > 0 ? `${metrics.overdueCount} units overdue` : metrics.comparison.subtext}
                    isAlert={metrics.overdueCount > 0}
                />
                <MetricCard
                    title="Rent Collected"
                    value={formatIN(metrics.rentCollected)}
                    icon={IndianRupee}
                    subtext="For this month"
                />
                <MetricCard
                    title="Rent Due"
                    value={formatIN(metrics.rentDue)}
                    icon={IndianRupee}
                    subtext="Unpaid / Overdue"
                    isAlert={metrics.rentDue > 0}
                />
                <MetricCard
                    title="Annual Run Rate"
                    value={formatIN(metrics.runRate)}
                    icon={TrendingUp}
                    subtext="This month × 12"
                />
                <MetricCard
                    title="Total Electricity"
                    value={formatIN(metrics.totalElec)}
                    icon={Zap}
                />
                <MetricCard
                    title="Total Water"
                    value={formatIN(metrics.totalWater)}
                    icon={Droplet}
                />
            </div>

            {/* Visual Analytics Row */}
            <div className="grid grid-cols-1 gap-6 min-w-0">

                {/* Historical Utility Trend Line Chart */}
                <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm min-w-0">
                    <h3 className="text-sm font-bold text-slate-800 tracking-tight mb-6 flex items-center gap-2">
                        <TrendingUp size={16} className="text-blue-500" />
                        Utility Bill Trends (Saved months)
                    </h3>
                    <div className="h-72 w-full min-w-0 overflow-hidden">
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                            <LineChart data={metrics.trendData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                <XAxis
                                    dataKey="month"
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fontSize: 10, fill: '#64748b' }}
                                    dy={10}
                                    tickFormatter={(val) => {
                                        const date = new Date(val + '-01');
                                        return date.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
                                    }}
                                />
                                <YAxis
                                    axisLine={false}
                                    tickLine={false}
                                    tickFormatter={formatShortIN}
                                    tick={{ fontSize: 10, fill: '#64748b' }}
                                />
                                <Tooltip
                                    cursor={{ stroke: '#cbd5e1', strokeWidth: 1, strokeDasharray: '4 4' }}
                                    contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                                    formatter={(value) => formatIN(value)}
                                    labelFormatter={(label) => `Billing Month: ${label}`}
                                />
                                <Legend wrapperStyle={{ fontSize: '11px', fontWeight: 'bold' }} />

                                <Line
                                    type="monotone"
                                    dataKey="elecTotal"
                                    name="Electricity Bills"
                                    stroke="#f59e0b"
                                    strokeWidth={3}
                                    dot={{ r: 4, strokeWidth: 2 }}
                                    activeDot={{ r: 6, stroke: '#f59e0b', strokeWidth: 0 }}
                                />
                                <Line
                                    type="monotone"
                                    dataKey="waterTotal"
                                    name="Water Bills"
                                    stroke="#3b82f6"
                                    strokeWidth={3}
                                    dot={{ r: 4, strokeWidth: 2 }}
                                    activeDot={{ r: 6, stroke: '#3b82f6', strokeWidth: 0 }}
                                />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm min-w-0">
                    <h3 className="text-sm font-bold text-slate-800 tracking-tight mb-6 flex items-center gap-2">
                        <IndianRupee size={16} className="text-slate-700" />
                        Rent and electricity by floor ({currentMonth})
                    </h3>
                    <div className="h-72 w-full min-w-0 overflow-hidden">
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                            <BarChart data={metrics.floorData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                <XAxis dataKey="floor" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} dy={10} interval={0} />
                                <YAxis yAxisId="rent" axisLine={false} tickLine={false} tickFormatter={formatShortIN} tick={{ fontSize: 10, fill: '#64748b' }} />
                                <YAxis yAxisId="electricity" orientation="right" axisLine={false} tickLine={false} tickFormatter={formatShortIN} tick={{ fontSize: 10, fill: '#64748b' }} />
                                <Tooltip
                                    cursor={{ fill: '#f8fafc' }}
                                    contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                                    formatter={(value) => formatIN(value)}
                                />
                                <Legend wrapperStyle={{ fontSize: '11px', fontWeight: 'bold' }} />
                                <Bar yAxisId="rent" dataKey="rent" name="Rent" fill="#0f172a" radius={[6, 6, 0, 0]} />
                                <Bar yAxisId="electricity" dataKey="electricity" name="Electricity" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>

            </div>
        </div>
    );
}
