import type { EmployeeAttendance, SalaryType, ShiftMultiplier } from "@/types/database";

export const SHIFT_OPTIONS: Array<{ value: ShiftMultiplier; label: string; shortLabel: string }> = [
  { value: 0, label: "Absent (0)", shortLabel: "Absent" },
  { value: 1, label: "1 Shift", shortLabel: "1" },
  { value: 1.5, label: "1.5 Shifts", shortLabel: "1.5" },
  { value: 2, label: "2 Shifts", shortLabel: "2" },
  { value: 2.5, label: "2.5 Shifts", shortLabel: "2.5" },
  { value: 3, label: "3 Shifts", shortLabel: "3" },
];

export function deriveDailyRate(salaryType: SalaryType, baseRate: number): number {
  const safeRate = Number.isFinite(Number(baseRate)) ? Math.max(0, Number(baseRate)) : 0;
  if (salaryType === "daily") return Math.round(safeRate * 100) / 100;
  return Math.round((safeRate / 30) * 100) / 100;
}

export function calculateShiftSalary(
  salaryType: SalaryType,
  baseRate: number,
  shiftMultiplier: ShiftMultiplier
): { dailyRate: number; earnedAmount: number } {
  const dailyRate = deriveDailyRate(salaryType, baseRate);
  const earnedAmount = Math.round(dailyRate * shiftMultiplier * 100) / 100;
  return { dailyRate, earnedAmount };
}

export function summarizeEmployeeMonthAttendance(
  records: EmployeeAttendance[],
  employeeId: string,
  salaryMonth: string
) {
  const matching = records.filter(
    (r) => r.employee_id === employeeId && r.salary_month === salaryMonth
  );
  const daysMarked = matching.length;
  const presentDays = matching.filter((r) => Number(r.shift_multiplier) > 0).length;
  const totalShifts = matching.reduce((sum, r) => sum + Number(r.shift_multiplier || 0), 0);
  const totalEarned =
    Math.round(matching.reduce((sum, r) => sum + Number(r.earned_amount || 0), 0) * 100) / 100;

  return {
    daysMarked,
    presentDays,
    totalShifts: Math.round(totalShifts * 100) / 100,
    totalEarned,
  };
}
