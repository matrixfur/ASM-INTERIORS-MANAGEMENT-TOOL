import { supabase } from "@/lib/supabase";
import { generateIdempotencyKey } from "@/lib/utils";
import type {
  AccountTransaction,
  FinancialAccount,
  PaymentMethod,
  TransactionCategory,
  TransactionType,
} from "@/types/database";

export async function listFinancialAccounts(): Promise<FinancialAccount[]> {
  const { data, error } = await supabase
    .from("financial_accounts")
    .select("*")
    .order("account_type", { ascending: true })
    .order("account_name", { ascending: true });

  if (error) throw error;
  return (data ?? []) as FinancialAccount[];
}

export async function createFinancialAccount(
  payload: {
    account_name: string;
    account_type: "cash" | "bank";
    bank_name?: string;
    account_number_masked?: string;
    opening_balance: number;
  },
  actorId: string
) {
  const { data, error } = await supabase
    .from("financial_accounts")
    .insert({
      account_name: payload.account_name.trim(),
      account_type: payload.account_type,
      bank_name: payload.bank_name?.trim() || null,
      account_number_masked: payload.account_number_masked?.trim() || null,
      opening_balance: payload.opening_balance,
      current_balance: payload.opening_balance,
      created_by: actorId,
    })
    .select("*")
    .single();

  if (error) throw error;
  return data as FinancialAccount;
}

export async function listTransactionCategories(): Promise<TransactionCategory[]> {
  const { data, error } = await supabase
    .from("transaction_categories")
    .select("*")
    .order("name", { ascending: true });

  if (error) throw error;
  return (data ?? []) as TransactionCategory[];
}

export async function listAccountTransactions(from?: string, to?: string): Promise<AccountTransaction[]> {
  let query = supabase
    .from("account_transactions")
    .select(
      `*,
      financial_account:financial_accounts!account_transactions_financial_account_id_fkey(id, account_name, account_type),
      lender:lenders(id, lender_code, company_name)`
    )
    .order("transaction_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (from) query = query.gte("transaction_date", from);
  if (to) query = query.lte("transaction_date", to);

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as AccountTransaction[];
}

export async function recordCompanyTransaction(payload: {
  transaction_date: string;
  transaction_type: TransactionType;
  direction?: "inflow" | "outflow" | "transfer";
  amount: number;
  description: string;
  category_id?: string;
  category_name?: string;
  payment_method: PaymentMethod;
  financial_account_id: string;
  destination_account_id?: string;
  lender_id?: string;
  vendor_name?: string;
  reference_number?: string;
  notes?: string;
  attachment_urls?: string[];
  idempotency_key?: string;
}): Promise<AccountTransaction> {
  const { data, error } = await supabase.rpc("record_company_transaction", {
    p_transaction_date: payload.transaction_date,
    p_transaction_type: payload.transaction_type,
    p_amount: payload.amount,
    p_description: payload.description.trim(),
    p_financial_account_id: payload.financial_account_id,
    p_payment_method: payload.payment_method,
    p_direction: payload.direction || null,
    p_category_id: payload.category_id || null,
    p_category_name: payload.category_name || null,
    p_destination_account_id: payload.destination_account_id || null,
    p_lender_id: payload.lender_id || null,
    p_customer_id: null,
    p_vendor_name: payload.vendor_name?.trim() || null,
    p_reference_number: payload.reference_number?.trim() || null,
    p_notes: payload.notes?.trim() || null,
    p_attachment_urls: payload.attachment_urls ?? [],
    p_idempotency_key: payload.idempotency_key || generateIdempotencyKey("ctx"),
  });

  if (error) throw error;
  return data as AccountTransaction;
}

export async function updateTransactionMetadata(
  transactionId: string,
  updates: { description: string; reference_number?: string; notes?: string }
) {
  const { data, error } = await supabase
    .from("account_transactions")
    .update({
      description: updates.description.trim(),
      reference_number: updates.reference_number?.trim() || null,
      notes: updates.notes?.trim() || null,
    })
    .eq("id", transactionId)
    .select("*")
    .single();

  if (error) throw error;
  return data as AccountTransaction;
}

export async function reverseCompanyTransaction(transactionId: string, reason: string) {
  const { data, error } = await supabase.rpc("reverse_company_transaction", {
    p_transaction_id: transactionId,
    p_reason: reason.trim(),
  });

  if (error) throw error;
  return data as AccountTransaction;
}

export async function recordSimpleAccountEntry(payload: {
  date: string;
  entry_type: "income" | "operating_expense";
  particulars: string;
  payment_mode: "cash" | "upi";
  amount: number;
  notes?: string;
}): Promise<AccountTransaction> {
  const { data, error } = await supabase.rpc("record_simple_account_entry", {
    p_date: payload.date,
    p_entry_type: payload.entry_type,
    p_particulars: payload.particulars.trim(),
    p_payment_mode: payload.payment_mode,
    p_amount: payload.amount,
    p_notes: payload.notes?.trim() || null,
    p_idempotency_key: generateIdempotencyKey("acc-entry"),
  });

  if (error) throw error;
  return data as AccountTransaction;
}

export async function updateSimpleAccountEntry(payload: {
  transaction_id: string;
  date: string;
  entry_type: "income" | "operating_expense";
  particulars: string;
  payment_mode: "cash" | "upi";
  amount: number;
  notes?: string;
}): Promise<AccountTransaction> {
  const { data, error } = await supabase.rpc("update_simple_account_entry", {
    p_transaction_id: payload.transaction_id,
    p_date: payload.date,
    p_entry_type: payload.entry_type,
    p_particulars: payload.particulars.trim(),
    p_payment_mode: payload.payment_mode,
    p_amount: payload.amount,
    p_notes: payload.notes?.trim() || null,
  });

  if (error) throw error;
  return data as AccountTransaction;
}

export async function deleteAccountEntry(transactionId: string): Promise<void> {
  const { error } = await supabase.rpc("delete_account_entry", {
    p_transaction_id: transactionId,
  });

  if (error) throw error;
}
