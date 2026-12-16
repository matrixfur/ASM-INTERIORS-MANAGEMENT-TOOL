import { describe, expect, it } from "vitest";
import {
  calculateShiftSalary,
  deriveDailyRate,
  summarizeEmployeeMonthAttendance,
} from "../attendanceUtils";
import type { EmployeeAttendance } from "@/types/database";

describe("attendanceUtils shift salary calculation", () => {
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

  it("derives proportional daily rate for monthly employees and sums monthly attendance", () => {
    expect(deriveDailyRate("monthly", 30000)).toBe(1000);
    expect(calculateShiftSalary("monthly", 30000, 2)).toEqual({
      dailyRate: 1000,
      earnedAmount: 2000,
    });

    const records: EmployeeAttendance[] = [
      {
        id: "1",
        employee_id: "emp-1",
        attendance_date: "2026-12-01",
        salary_month: "2026-12",
        shift_multiplier: 1,
        daily_rate_snapshot: 800,
        earned_amount: 800,
        project_id: null,
        notes: null,
        marked_by: "mgr-1",
        created_at: "2026-12-01T08:00:00Z",
        updated_at: "2026-12-01T08:00:00Z",
      },
      {
        id: "2",
        employee_id: "emp-1",
        attendance_date: "2026-12-02",
        salary_month: "2026-12",
        shift_multiplier: 2.5,
        daily_rate_snapshot: 800,
        earned_amount: 2000,
        project_id: null,
        notes: null,
        marked_by: "mgr-1",
        created_at: "2026-12-02T08:00:00Z",
        updated_at: "2026-12-02T08:00:00Z",
      },
      {
        id: "3",
        employee_id: "emp-1",
        attendance_date: "2026-12-03",
        salary_month: "2026-12",
        shift_multiplier: 0,
        daily_rate_snapshot: 800,
        earned_amount: 0,
        project_id: null,
        notes: null,
        marked_by: "mgr-1",
        created_at: "2026-12-03T08:00:00Z",
        updated_at: "2026-12-03T08:00:00Z",
      },
    ];

    expect(summarizeEmployeeMonthAttendance(records, "emp-1", "2026-12")).toEqual({
      daysMarked: 3,
      presentDays: 2,
      totalShifts: 3.5,
      totalEarned: 2800,
    });
  });
});
