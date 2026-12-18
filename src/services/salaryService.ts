import { supabase } from "@/lib/supabase";
import { generateIdempotencyKey } from "@/lib/utils";
import type {
  EmployeeAttendance,
  EmployeeSalarySetting,
  PaymentMethod,
  SalaryAdvance,
  SalaryAdvanceRepayment,
  SalaryDeduction,
  SalaryPayment,
} from "@/types/database";

export async function listSalaryAccountsOverview() {
  const [empRes, settingsRes, paymentsRes, advancesRes, repaymentsRes, deductionsRes, attendanceRes] =
    await Promise.all([
      supabase
        .from("employees")
        .select("*")
        .is("deleted_at", null)
        .order("full_name", { ascending: true }),
      supabase.from("employee_salary_settings").select("*"),
      supabase.from("salary_payments").select("*").order("payment_date", { ascending: false }),
      supabase.from("salary_advances").select("*").order("advance_date", { ascending: false }),
      supabase
        .from("salary_advance_repayments")
        .select("*")
        .order("repayment_date", { ascending: false }),
      supabase.from("salary_deductions").select("*").order("deduction_date", { ascending: false }),
      supabase.from("employee_attendance").select("*").order("attendance_date", { ascending: false }),
    ]);

  if (empRes.error) throw empRes.error;
  return {
    employees: empRes.data ?? [],
    settings: (settingsRes.data ?? []) as EmployeeSalarySetting[],
    payments: (paymentsRes.data ?? []) as SalaryPayment[],
    advances: (advancesRes.data ?? []) as SalaryAdvance[],
    repayments: (repaymentsRes.data ?? []) as SalaryAdvanceRepayment[],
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
  pay_period_type?: "weekly" | "monthly" | "custom";
  period_start?: string;
  period_end?: string;
  expected_salary?: number;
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
    p_pay_period_type: payload.pay_period_type || "weekly",
    p_period_start: payload.period_start || null,
    p_period_end: payload.period_end || null,
    p_expected_salary: payload.expected_salary ?? null,
  });

  if (error) throw error;
  return data as SalaryPayment;
}

export async function settleEmployeeAdvance(payload: {
  employee_id: string;
  amount: number;
  repayment_date: string;
  payment_method: PaymentMethod;
  reference_number?: string;
  remarks?: string;
}) {
  const { data, error } = await supabase.rpc("settle_employee_advance", {
    p_employee_id: payload.employee_id,
    p_amount: payload.amount,
    p_repayment_date: payload.repayment_date,
    p_payment_method: payload.payment_method,
    p_reference_number: payload.reference_number || null,
    p_remarks: payload.remarks || null,
  });

  if (error) throw error;
  return data as SalaryAdvanceRepayment;
}

function isMissingRpcError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string };
  return (
    e.code === "PGRST202" ||
    e.code === "42883" ||
    (e.message || "").toLowerCase().includes("could not find the function")
  );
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
  const { data, error } = await supabase.rpc("record_salary_advance", {
    p_employee_id: payload.employee_id,
    p_amount: payload.amount,
    p_advance_date: payload.advance_date,
    p_payment_method: payload.payment_method,
    p_reference_number: payload.reference_number || null,
    p_remarks: payload.remarks || null,
  });

  if (error) {
    if (isMissingRpcError(error)) {
      const { data: fallback, error: fbErr } = await supabase
        .from("salary_advances")
        .insert({
          ...payload,
          remaining_amount: payload.amount,
          created_by: actorId,
        })
        .select("*")
        .single();
      if (fbErr) throw fbErr;
      return fallback as SalaryAdvance;
    }
    throw error;
  }
  return data as SalaryAdvance;
}

export async function updateSalaryAdvance(payload: {
  advance_id: string;
  amount: number;
  remaining_amount: number;
  advance_date: string;
  payment_method: PaymentMethod;
  reference_number?: string;
  remarks?: string;
}) {
  const { data, error } = await supabase.rpc("update_salary_advance", {
    p_advance_id: payload.advance_id,
    p_amount: payload.amount,
    p_remaining_amount: payload.remaining_amount,
    p_advance_date: payload.advance_date,
    p_payment_method: payload.payment_method,
    p_reference_number: payload.reference_number || null,
    p_remarks: payload.remarks || null,
  });

  if (error) {
    if (isMissingRpcError(error)) {
      const { data: fallback, error: fbErr } = await supabase
        .from("salary_advances")
        .update({
          amount: payload.amount,
          remaining_amount: payload.remaining_amount,
          advance_date: payload.advance_date,
          payment_method: payload.payment_method,
          reference_number: payload.reference_number || null,
          remarks: payload.remarks || null,
        })
        .eq("id", payload.advance_id)
        .select("*")
        .single();
      if (fbErr) throw fbErr;
      return fallback as SalaryAdvance;
    }
    throw error;
  }
  return data as SalaryAdvance;
}

export async function deleteSalaryAdvance(advanceId: string): Promise<void> {
  const { error } = await supabase.rpc("delete_salary_advance", {
    p_advance_id: advanceId,
  });

  if (error) {
    if (isMissingRpcError(error)) {
      const { error: fbErr } = await supabase
        .from("salary_advances")
        .delete()
        .eq("id", advanceId);
      if (fbErr) throw fbErr;
      return;
    }
    throw error;
  }
}

export async function deleteSalaryAdvanceRepayment(repaymentId: string): Promise<void> {
  const { error } = await supabase.rpc("delete_salary_advance_repayment", {
    p_repayment_id: repaymentId,
  });

  if (error) {
    if (isMissingRpcError(error)) {
      const { error: fbErr } = await supabase
        .from("salary_advance_repayments")
        .delete()
        .eq("id", repaymentId);
      if (fbErr) throw fbErr;
      return;
    }
    throw error;
  }
}

export async function deleteSalaryPayment(paymentId: string): Promise<void> {
  const { error } = await supabase.rpc("delete_salary_payment", {
    p_payment_id: paymentId,
  });

  if (error) {
    if (isMissingRpcError(error)) {
      const { error: fbErr } = await supabase
        .from("salary_payments")
        .delete()
        .eq("id", paymentId);
      if (fbErr) throw fbErr;
      return;
    }
    throw error;
  }
}

export async function clearEmployeeAdvanceHistory(employeeId: string): Promise<void> {
  const { error } = await supabase.rpc("clear_employee_advance_history", {
    p_employee_id: employeeId,
  });

  if (error) {
    if (isMissingRpcError(error)) {
      const { error: repErr } = await supabase
        .from("salary_advance_repayments")
        .delete()
        .eq("employee_id", employeeId);
      if (repErr) throw repErr;

      const { error: advErr } = await supabase
        .from("salary_advances")
        .delete()
        .eq("employee_id", employeeId);
      if (advErr) throw advErr;
      return;
    }
    throw error;
  }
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
