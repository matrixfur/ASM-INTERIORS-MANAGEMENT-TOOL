import { describe, expect, it } from "vitest";
import {
  calculatePaymentAndOverpayment,
  calculateShiftSalary,
  deriveDailyRate,
  filterAttendanceByBranch,
  getWeekBounds,
  summarizeBranchPeriodAttendance,
  summarizeEmployeeMonthAttendance,
  summarizeEmployeePeriodAttendance,
} from "../attendanceUtils";
import type { EmployeeAttendance } from "@/types/database";

describe("attendanceUtils shift salary, weekly summary & overpayment calculations", () => {
  it("computes daily wage multiplied by shift (1, 1.5, 2, 2.5, 3, 0)", () => {
    expect(calculateShiftSalary("daily", 800, 1)).toEqual({
      dailyRate: 800,
      earnedAmount: 800,
    });
    expect(calculateShiftSalary("daily", 800, 1.5)).toEqual({
      dailyRate: 800,
      earnedAmount: 1200,
    });
    expect(calculateShiftSalary("daily", 800, 2)).toEqual({
      dailyRate: 800,
      earnedAmount: 1600,
    });
    expect(calculateShiftSalary("daily", 800, 2.5)).toEqual({
      dailyRate: 800,
      earnedAmount: 2000,
    });
    expect(calculateShiftSalary("daily", 800, 3)).toEqual({
      dailyRate: 800,
      earnedAmount: 2400,
    });
    expect(calculateShiftSalary("daily", 800, 0)).toEqual({
      dailyRate: 800,
      earnedAmount: 0,
    });
  });

  it("summarizes weekly (Mon-Sun) and monthly attendance accurately", () => {
    expect(deriveDailyRate("monthly", 30000)).toBe(1000);
    const bounds = getWeekBounds("2026-12-16");
    expect(bounds.weekStart).toBe("2026-12-14");
    expect(bounds.weekEnd).toBe("2026-12-20");
    expect(bounds.days).toHaveLength(7);

    const records: EmployeeAttendance[] = [
      {
        id: "1",
        employee_id: "emp-1",
        attendance_date: "2026-12-14",
        salary_month: "2026-12",
        shift_multiplier: 1,
        daily_rate_snapshot: 800,
        earned_amount: 800,
        project_id: null,
        notes: null,
        marked_by: "mgr-1",
        created_at: "2026-12-14T08:00:00Z",
        updated_at: "2026-12-14T08:00:00Z",
      },
      {
        id: "2",
        employee_id: "emp-1",
        attendance_date: "2026-12-15",
        salary_month: "2026-12",
        shift_multiplier: 2.5,
        daily_rate_snapshot: 800,
        earned_amount: 2000,
        project_id: null,
        notes: null,
        marked_by: "mgr-1",
        created_at: "2026-12-15T08:00:00Z",
        updated_at: "2026-12-15T08:00:00Z",
      },
      {
        id: "3",
        employee_id: "emp-1",
        attendance_date: "2026-12-03",
        salary_month: "2026-12",
        shift_multiplier: 1,
        daily_rate_snapshot: 800,
        earned_amount: 800,
        project_id: null,
        notes: null,
        marked_by: "mgr-1",
        created_at: "2026-12-03T08:00:00Z",
        updated_at: "2026-12-03T08:00:00Z",
      },
    ];

    expect(
      summarizeEmployeePeriodAttendance(records, "emp-1", bounds.weekStart, bounds.weekEnd)
    ).toEqual({
      daysMarked: 2,
      presentDays: 2,
      totalShifts: 3.5,
      totalEarned: 2800,
    });

    expect(summarizeEmployeeMonthAttendance(records, "emp-1", "2026-12")).toEqual({
      daysMarked: 3,
      presentDays: 3,
      totalShifts: 4.5,
      totalEarned: 3600,
    });
  });

  it("converts salary overpayment automatically into an employee advance", () => {
    // Earned 4000, no deductions, paid 5500 -> settles 4000 salary and creates 1500 advance
    expect(calculatePaymentAndOverpayment(4000, 0, 0, 5500)).toEqual({
      netPayable: 4000,
      salarySettled: 4000,
      overpaidToAdvance: 1500,
    });

    // Earned 4000, 500 advance retaken, paid 3500 -> exact settlement, 0 overpayment
    expect(calculatePaymentAndOverpayment(4000, 500, 0, 3500)).toEqual({
      netPayable: 3500,
      salarySettled: 4000,
      overpaidToAdvance: 0,
    });

    expect(
      calculatePaymentAndOverpayment(4000, 0, 0, 2500)
    ).toEqual({
      netPayable: 4000,
      salarySettled: 2500,
      overpaidToAdvance: 0,
    });
  });

  it("summarizes Pollachi branch attendance separately while keeping salary intact", () => {
    const bounds = getWeekBounds("2026-12-16");
    const records: EmployeeAttendance[] = [
      {
        id: "p1",
        employee_id: "emp-1",
        attendance_date: "2026-12-14",
        salary_month: "2026-12",
        shift_multiplier: 1.5,
        daily_rate_snapshot: 1000,
        earned_amount: 1500,
        branch: "pollachi",
        project_id: null,
        notes: null,
        marked_by: "mgr-1",
        created_at: "2026-12-14T08:00:00Z",
        updated_at: "2026-12-14T08:00:00Z",
      },
      {
        id: "m1",
        employee_id: "emp-2",
        attendance_date: "2026-12-15",
        salary_month: "2026-12",
        shift_multiplier: 2,
        daily_rate_snapshot: 800,
        earned_amount: 1600,
        branch: "main",
        project_id: null,
        notes: null,
        marked_by: "mgr-1",
        created_at: "2026-12-15T08:00:00Z",
        updated_at: "2026-12-15T08:00:00Z",
      },
    ];

    expect(filterAttendanceByBranch(records, "pollachi")).toHaveLength(1);
    expect(
      summarizeBranchPeriodAttendance(records, bounds.weekStart, bounds.weekEnd, "pollachi")
    ).toEqual({
      staffCount: 1,
      presentDays: 1,
      totalShifts: 1.5,
      totalEarned: 1500,
    });
    expect(
      summarizeBranchPeriodAttendance(records, bounds.weekStart, bounds.weekEnd, "main")
    ).toEqual({
      staffCount: 1,
      presentDays: 1,
      totalShifts: 2,
      totalEarned: 1600,
    });
  });
});
