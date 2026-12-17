import { supabase } from "@/lib/supabase";
import { generateIdempotencyKey } from "@/lib/utils";
import type { Lender, Loan, LoanPayment } from "@/types/database";

export async function listLenders(): Promise<Lender[]> {
  const { data, error } = await supabase
    .from("lenders")
    .select("*")
    .order("company_name", { ascending: true });

  if (error) throw error;
  return (data ?? []) as Lender[];
}

export async function createLender(
  payload: {
    company_name: string;
    contact_person?: string;
    phone?: string;
    opening_outstanding_balance: number;
    credit_limit: number;
    interest_rate: number;
    due_date?: string;
    notes?: string;
  },
  actorId: string
): Promise<Lender> {
  const { data, error } = await supabase
    .from("lenders")
    .insert({
      company_name: payload.company_name.trim(),
      contact_person: payload.contact_person?.trim() || null,
      phone: payload.phone?.trim() || null,
      opening_outstanding_balance: payload.opening_outstanding_balance,
      current_outstanding_balance: payload.opening_outstanding_balance,
      credit_limit: payload.credit_limit,
      interest_rate: payload.interest_rate,
      due_date: payload.due_date || null,
      notes: payload.notes?.trim() || null,
      created_by: actorId,
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as Lender;
}

export async function listLenderLedger(lenderId?: string) {
  let loansQ = supabase.from("loans").select("*").order("disbursement_date", { ascending: false });
  let paymentsQ = supabase.from("loan_payments").select("*").order("payment_date", { ascending: false });

  if (lenderId) {
    loansQ = loansQ.eq("lender_id", lenderId);
    paymentsQ = paymentsQ.eq("lender_id", lenderId);
  }

  const [loansRes, paymentsRes] = await Promise.all([loansQ, paymentsQ]);
  if (loansRes.error) throw loansRes.error;
  if (paymentsRes.error) throw paymentsRes.error;

  return {
    loans: (loansRes.data ?? []) as Loan[],
    payments: (paymentsRes.data ?? []) as LoanPayment[],
  };
}

export async function recordLenderPayment(payload: {
  lender_id: string;
  payment_date: string;
  amount: number;
  payment_mode: "cash" | "upi";
  notes?: string;
}): Promise<LoanPayment> {
  const { data, error } = await supabase.rpc("record_lender_payment", {
    p_lender_id: payload.lender_id,
    p_payment_date: payload.payment_date,
    p_amount: payload.amount,
    p_payment_mode: payload.payment_mode,
    p_notes: payload.notes?.trim() || null,
    p_idempotency_key: generateIdempotencyKey("lender-pay"),
  });

  if (error) throw error;
  return data as LoanPayment;
}

export async function updateLenderPayment(payload: {
  loan_payment_id: string;
  payment_date: string;
  amount: number;
  payment_mode: "cash" | "upi";
  notes?: string;
}): Promise<LoanPayment> {
  const { data, error } = await supabase.rpc("update_lender_payment", {
    p_loan_payment_id: payload.loan_payment_id,
    p_payment_date: payload.payment_date,
    p_amount: payload.amount,
    p_payment_mode: payload.payment_mode,
    p_notes: payload.notes?.trim() || null,
  });

  if (error) throw error;
  return data as LoanPayment;
}

export async function updateLenderCompany(payload: {
  lender_id: string;
  company_name: string;
  owner_name: string;
  total_to_pay: number;
  phone?: string;
  notes?: string;
}): Promise<Lender> {
  const { data, error } = await supabase.rpc("update_lender_company", {
    p_lender_id: payload.lender_id,
    p_company_name: payload.company_name.trim(),
    p_owner_name: payload.owner_name.trim(),
    p_total_to_pay: payload.total_to_pay,
    p_phone: payload.phone?.trim() || null,
    p_notes: payload.notes?.trim() || null,
  });

  if (error) throw error;
  return data as Lender;
}

export async function recordBusinessPurchase(payload: {
  business_id: string;
  purchase_date: string;
  amount: number;
  product_name?: string;
  quantity?: number;
  unit?: string;
  rate_per_unit?: number;
  notes?: string;
}): Promise<Loan> {
  const { data, error } = await supabase.rpc("record_business_purchase", {
    p_business_id: payload.business_id,
    p_purchase_date: payload.purchase_date,
    p_amount: payload.amount,
    p_notes: payload.notes?.trim() || null,
    p_product_name: payload.product_name?.trim() || null,
    p_quantity: payload.quantity ?? null,
    p_unit: payload.unit?.trim() || null,
    p_rate_per_unit: payload.rate_per_unit ?? null,
  });

  if (error) throw error;
  return data as Loan;
}

export async function updateBusinessPurchase(payload: {
  loan_id: string;
  purchase_date: string;
  amount: number;
  product_name?: string;
  quantity?: number;
  unit?: string;
  rate_per_unit?: number;
  notes?: string;
}): Promise<Loan> {
  const { data, error } = await supabase.rpc("update_business_purchase", {
    p_loan_id: payload.loan_id,
    p_purchase_date: payload.purchase_date,
    p_amount: payload.amount,
    p_notes: payload.notes?.trim() || null,
    p_product_name: payload.product_name?.trim() || null,
    p_quantity: payload.quantity ?? null,
    p_unit: payload.unit?.trim() || null,
    p_rate_per_unit: payload.rate_per_unit ?? null,
  });

  if (error) throw error;
  return data as Loan;
}

export async function deleteBusinessPurchase(loanId: string): Promise<void> {
  const { error } = await supabase.rpc("delete_business_purchase", {
    p_loan_id: loanId,
  });

  if (error) throw error;
}

export async function deleteBusinessPayment(loanPaymentId: string): Promise<void> {
  const { error } = await supabase.rpc("delete_business_payment", {
    p_loan_payment_id: loanPaymentId,
  });

  if (error) throw error;
}
