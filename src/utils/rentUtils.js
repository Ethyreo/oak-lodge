/**
 * rentUtils.js
 * Helper functions to query dynamic rent amounts based on cycles.
 */
import { cycleForMonth, rentDueForMonth } from '../domain/building.js';

// Returns "YYYY-MM" offset by months
export function addMonths(dateString, monthsToAdd) {
    const [year, month] = dateString.split('-').map(Number);
    const totalMonths = year * 12 + month - 1 + monthsToAdd;
    const newYear = Math.floor(totalMonths / 12);
    const newMonth = (totalMonths % 12) + 1;
    return `${newYear}-${newMonth.toString().padStart(2, '0')}`;
}

export function getCurrentRentRecord(unit, targetMonth) {
    const cycles = unit?.rentCycles || unit?.rentHistory || [];
    return cycleForMonth(cycles, targetMonth);
}

export function getCurrentRentAmount(unit, targetMonth) {
    return rentDueForMonth(unit, targetMonth);
}

/** Percent change from the previous amount. Returns null when the earlier amount is missing or zero. */
export function monthOverMonthPercent(current, previous) {
    const next = Number(current);
    const prior = Number(previous);
    if (!Number.isFinite(next) || !Number.isFinite(prior) || prior <= 0) return null;
    return ((next - prior) / prior) * 100;
}

export function getExpiringRentCycles(buildingData, currentMonth, thresholdMonths = 1) {
    const expiring = [];
    const triggerMonth = addMonths(currentMonth, thresholdMonths);

    buildingData.floors.forEach(floor => {
        floor.units.forEach(unit => {
            if (unit.isPrivate) return;
            const record = getCurrentRentRecord(unit, currentMonth);
            if (record?.endMonth && record.endMonth >= currentMonth && record.endMonth <= triggerMonth) {
                expiring.push({
                    unit,
                    record
                });
            }
        });
    });

    return expiring;
}
