import { addDays, endOfWeek, format, parseISO, startOfWeek } from "date-fns";
import type {
  AttendanceBranch,
  EmployeeAttendance,
  SalaryType,
  ShiftMultiplier,
} from "@/types/database";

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

export function getWeekBounds(anchorDateStr: string) {
  const anchor = parseISO(anchorDateStr);
  const start = startOfWeek(anchor, { weekStartsOn: 1 });
  const end = endOfWeek(anchor, { weekStartsOn: 1 });
  const days = Array.from({ length: 7 }).map((_, i) => {
    const d = addDays(start, i);
    return {
      dateStr: format(d, "yyyy-MM-dd"),
      shortDay: format(d, "EEE"),
      shortDate: format(d, "dd MMM"),
    };
  });
  return {
    weekStart: format(start, "yyyy-MM-dd"),
    weekEnd: format(end, "yyyy-MM-dd"),
    label: `${format(start, "dd MMM")} – ${format(end, "dd MMM yyyy")}`,
    days,
  };
}

export function summarizeEmployeePeriodAttendance(
  records: EmployeeAttendance[],
  employeeId: string,
  periodStart: string,
  periodEnd: string
) {
  const matching = records.filter(
    (r) =>
      r.employee_id === employeeId &&
      r.attendance_date >= periodStart &&
      r.attendance_date <= periodEnd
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

/**
 * Computes how much of a salary cash disbursement goes toward settling salary vs.
 * automatically creating/increasing an employee advance when paid above net salary due.
 */
export function calculatePaymentAndOverpayment(
  expectedSalary: number,
  advanceDeducted: number,
  additionalDeductions: number,
  cashPaid: number
) {
  const expected = Math.max(0, Number(expectedSalary) || 0);
  const advDed = Math.max(0, Number(advanceDeducted) || 0);
  const addDed = Math.max(0, Number(additionalDeductions) || 0);
  const paid = Math.max(0, Number(cashPaid) || 0);
  const netPayable = Math.max(0, expected - advDed - addDed);

  if (expected > 0 && paid > netPayable) {
    return {
      netPayable,
      salarySettled: Math.round(expected * 100) / 100,
      overpaidToAdvance: Math.round((paid - netPayable) * 100) / 100,
    };
  }

  return {
    netPayable,
    salarySettled: Math.round((paid + advDed + addDed) * 100) / 100,
    overpaidToAdvance: 0,
  };
}

export function filterAttendanceByBranch(
  records: EmployeeAttendance[],
  branch: AttendanceBranch | "all"
): EmployeeAttendance[] {
  if (branch === "all") return records;
  return records.filter((r) => (r.branch || "main") === branch);
}

export function summarizeBranchPeriodAttendance(
  records: EmployeeAttendance[],
  periodStart: string,
  periodEnd: string,
  branch: AttendanceBranch
) {
  const matching = records.filter(
    (r) =>
      r.attendance_date >= periodStart &&
      r.attendance_date <= periodEnd &&
      (r.branch || "main") === branch
  );
  const employeeIds = new Set(
    matching.filter((r) => Number(r.shift_multiplier) > 0).map((r) => r.employee_id)
  );
  const presentDays = matching.filter((r) => Number(r.shift_multiplier) > 0).length;
  const totalShifts =
    Math.round(matching.reduce((sum, r) => sum + Number(r.shift_multiplier || 0), 0) * 100) / 100;
  const totalEarned =
    Math.round(matching.reduce((sum, r) => sum + Number(r.earned_amount || 0), 0) * 100) / 100;

  return {
    staffCount: employeeIds.size,
    presentDays,
    totalShifts,
    totalEarned,
  };
}
