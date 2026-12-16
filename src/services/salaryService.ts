import { supabase } from "@/lib/supabase";
import { generateIdempotencyKey } from "@/lib/utils";
import type {
  EmployeeAttendance,
  EmployeeSalarySetting,
  PaymentMethod,
  SalaryAdvance,
  SalaryDeduction,
  SalaryPayment,
} from "@/types/database";

export async function listSalaryAccountsOverview() {
  const [empRes, settingsRes, paymentsRes, advancesRes, deductionsRes, attendanceRes] =
    await Promise.all([
      supabase
        .from("employees")
        .select("*")
        .is("deleted_at", null)
        .order("full_name", { ascending: true }),
      supabase.from("employee_salary_settings").select("*"),
      supabase.from("salary_payments").select("*").order("payment_date", { ascending: false }),
      supabase.from("salary_advances").select("*").order("advance_date", { ascending: false }),
      supabase.from("salary_deductions").select("*").order("deduction_date", { ascending: false }),
      supabase.from("employee_attendance").select("*").order("attendance_date", { ascending: false }),
    ]);

  if (empRes.error) throw empRes.error;
  return {
    employees: empRes.data ?? [],
    settings: (settingsRes.data ?? []) as EmployeeSalarySetting[],
    payments: (paymentsRes.data ?? []) as SalaryPayment[],
    advances: (advancesRes.data ?? []) as SalaryAdvance[],
    deductions: (deductionsRes.data ?? []) as SalaryDeduction[],
    attendance: (attendanceRes.data ?? []) as EmployeeAttendance[],
  };
}

export async function upsertEmployeeSalarySettings(
  employeeId: string,
  payload: {
    salary_type: "daily" | "monthly";
    base_rate: number;
    overtime_rate?: number;
    effective_from: string;
    notes?: string;
  },
  actorId: string
) {
  const { error } = await supabase.from("employee_salary_settings").upsert(
    {
      employee_id: employeeId,
      salary_type: payload.salary_type,
      base_rate: payload.base_rate,
      overtime_rate: payload.overtime_rate ?? 0,
      effective_from: payload.effective_from,
      notes: payload.notes || null,
      updated_by: actorId,
    },
    { onConflict: "employee_id" }
  );
  if (error) throw error;

  await supabase
    .from("employees")
    .update({ salary_type: payload.salary_type, salary_amount: payload.base_rate })
    .eq("id", employeeId);
}

export async function recordSalaryPayment(payload: {
  employee_id: string;
  salary_month: string;
  amount: number;
  advance_deducted: number;
  additional_deductions: number;
  payment_date: string;
  payment_method: PaymentMethod;
  reference_number?: string;
  remarks?: string;
}) {
  const { data, error } = await supabase.rpc("record_salary_payment", {
    p_employee_id: payload.employee_id,
    p_salary_month: payload.salary_month,
    p_amount: payload.amount,
    p_advance_deducted: payload.advance_deducted,
    p_additional_deductions: payload.additional_deductions,
    p_payment_date: payload.payment_date,
    p_payment_method: payload.payment_method,
    p_reference_number: payload.reference_number || null,
    p_remarks: payload.remarks || null,
    p_idempotency_key: generateIdempotencyKey("sal"),
  });

  if (error) throw error;
  return data as SalaryPayment;
}

export async function recordSalaryAdvance(
  payload: {
    employee_id: string;
    amount: number;
    advance_date: string;
    payment_method: PaymentMethod;
    reference_number?: string;
    remarks?: string;
  },
  actorId: string
) {
  const { data, error } = await supabase
    .from("salary_advances")
    .insert({
      ...payload,
      remaining_amount: payload.amount,
      created_by: actorId,
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as SalaryAdvance;
}

export async function recordSalaryDeduction(
  payload: {
    employee_id: string;
    salary_month: string;
    amount: number;
    reason: string;
    deduction_date: string;
  },
  actorId: string
) {
  const { data, error } = await supabase
    .from("salary_deductions")
    .insert({
      ...payload,
      created_by: actorId,
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as SalaryDeduction;
}
