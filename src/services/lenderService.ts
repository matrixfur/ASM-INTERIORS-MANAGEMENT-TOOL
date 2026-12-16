import { supabase } from "@/lib/supabase";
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
