import { supabase } from "@/lib/supabase";
import type { AttendanceBranch, EmployeeAttendance, ShiftMultiplier } from "@/types/database";

export async function listAttendanceByDate(attendanceDate: string): Promise<EmployeeAttendance[]> {
  const { data, error } = await supabase
    .from("employee_attendance")
    .select(
      "*, employee:employees(id, employee_code, full_name, designation, salary_type, salary_amount), project:projects(id, order_code, project_name)"
    )
    .eq("attendance_date", attendanceDate)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as EmployeeAttendance[];
}

export async function listAttendanceByRange(
  fromDate: string,
  toDate: string
): Promise<EmployeeAttendance[]> {
  const { data, error } = await supabase
    .from("employee_attendance")
    .select(
      "*, employee:employees(id, employee_code, full_name, designation, salary_type, salary_amount), project:projects(id, order_code, project_name)"
    )
    .gte("attendance_date", fromDate)
    .lte("attendance_date", toDate)
    .order("attendance_date", { ascending: false });

  if (error) throw error;
  return (data ?? []) as EmployeeAttendance[];
}

export async function listAttendanceByMonth(salaryMonth: string): Promise<EmployeeAttendance[]> {
  const { data, error } = await supabase
    .from("employee_attendance")
    .select(
      "*, employee:employees(id, employee_code, full_name, designation, salary_type, salary_amount), project:projects(id, order_code, project_name)"
    )
    .eq("salary_month", salaryMonth)
    .order("attendance_date", { ascending: false });

  if (error) throw error;
  return (data ?? []) as EmployeeAttendance[];
}

export async function upsertEmployeeAttendance(payload: {
  employee_id: string;
  attendance_date: string;
  shift_multiplier: ShiftMultiplier;
  branch?: AttendanceBranch;
  project_id?: string | null;
  notes?: string | null;
}): Promise<EmployeeAttendance> {
  const { data, error } = await supabase.rpc("upsert_employee_attendance", {
    p_employee_id: payload.employee_id,
    p_attendance_date: payload.attendance_date,
    p_shift_multiplier: payload.shift_multiplier,
    p_project_id: payload.project_id || null,
    p_notes: payload.notes || null,
    p_branch: payload.branch || "main",
  });

  if (error) throw error;
  return data as EmployeeAttendance;
}
