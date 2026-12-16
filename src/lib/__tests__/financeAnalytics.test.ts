import { describe, expect, it } from "vitest";
import {
  buildMonthlyPerformanceSeries,
  calculateFinancialSummary,
  calculateLenderLedgerStats,
} from "../financeAnalytics";
import type { AccountTransaction, FinancialAccount, Lender, Loan, LoanPayment } from "@/types/database";

const accounts: FinancialAccount[] = [
  {
    id: "acc-cash",
    account_name: "Office Cash",
    account_type: "cash",
    bank_name: null,
    account_number_masked: null,
    opening_balance: 50000,
    current_balance: 75000,
    is_active: true,
    created_by: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "acc-bank",
    account_name: "HDFC Bank",
    account_type: "bank",
    bank_name: "HDFC",
    account_number_masked: "1234",
    opening_balance: 200000,
    current_balance: 450000,
    is_active: true,
    created_by: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const lenders: Lender[] = [
  {
    id: "lnd-1",
    lender_code: "LND-0001",
    company_name: "ABC Finance",
    contact_person: "Arun",
    phone: "9999999999",
    opening_outstanding_balance: 500000,
    current_outstanding_balance: 400000,
    credit_limit: 1000000,
    interest_rate: 12,
    due_date: null,
    notes: null,
    is_active: true,
    created_by: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const baseTx = {
  category_id: null,
  category_name: null,
  payment_method: "bank_transfer" as const,
  destination_account_id: null,
  customer_id: null,
  vendor_name: null,
  reference_number: null,
  notes: null,
  attachment_urls: [],
  created_by: "owner-1",
  created_at: "2026-01-15T00:00:00Z",
  updated_at: "2026-01-15T00:00:00Z",
};

describe("financeAnalytics accounting rules", () => {
  it("separates principal repayments and interest from operating expenses and ignores internal transfers", () => {
    const txs: AccountTransaction[] = [
      {
        ...baseTx,
        id: "1",
        transaction_code: "TXN-00001",
        transaction_date: "2026-01-05",
        transaction_type: "customer_payment",
        direction: "inflow",
        amount: 300000,
        description: "Villa interior milestone",
        financial_account_id: "acc-bank",
        lender_id: null,
        loan_id: null,
        idempotency_key: "k1",
        is_reversed: false,
        reversed_transaction_id: null,
        reversal_reason: null,
      },
      {
        ...baseTx,
        id: "2",
        transaction_code: "TXN-00002",
        transaction_date: "2026-01-06",
        transaction_type: "operating_expense",
        direction: "outflow",
        amount: 80000,
        description: "Plywood & laminates",
        financial_account_id: "acc-bank",
        lender_id: null,
        loan_id: null,
        idempotency_key: "k2",
        is_reversed: false,
        reversed_transaction_id: null,
        reversal_reason: null,
      },
      {
        ...baseTx,
        id: "3",
        transaction_code: "TXN-00003",
        transaction_date: "2026-01-08",
        transaction_type: "loan_repayment",
        direction: "outflow",
        amount: 100000,
        description: "ABC Finance principal repayment",
        financial_account_id: "acc-bank",
        lender_id: "lnd-1",
        loan_id: null,
        idempotency_key: "k3",
        is_reversed: false,
        reversed_transaction_id: null,
        reversal_reason: null,
      },
      {
        ...baseTx,
        id: "4",
        transaction_code: "TXN-00004",
        transaction_date: "2026-01-09",
        transaction_type: "interest_payment",
        direction: "outflow",
        amount: 5000,
        description: "ABC Finance monthly interest",
        financial_account_id: "acc-bank",
        lender_id: "lnd-1",
        loan_id: null,
        idempotency_key: "k4",
        is_reversed: false,
        reversed_transaction_id: null,
        reversal_reason: null,
      },
      {
        ...baseTx,
        id: "5",
        transaction_code: "TXN-00005",
        transaction_date: "2026-01-10",
        transaction_type: "bank_transfer",
        direction: "transfer",
        amount: 25000,
        description: "Bank to office cash transfer",
        financial_account_id: "acc-bank",
        destination_account_id: "acc-cash",
        lender_id: null,
        loan_id: null,
        idempotency_key: "k5",
        is_reversed: false,
        reversed_transaction_id: null,
        reversal_reason: null,
      },
      {
        ...baseTx,
        id: "6",
        transaction_code: "TXN-00006",
        transaction_date: "2026-01-11",
        transaction_type: "income",
        direction: "inflow",
        amount: 50000,
        description: "Reversed duplicate entry",
        financial_account_id: "acc-bank",
        lender_id: null,
        loan_id: null,
        idempotency_key: "k6",
        is_reversed: true,
        reversed_transaction_id: null,
        reversal_reason: "Duplicate",
      },
    ];

    const summary = calculateFinancialSummary(txs, accounts, lenders);

    expect(summary.totalIncome).toBe(300000);
    expect(summary.operatingExpenses).toBe(80000);
    expect(summary.interestExpense).toBe(5000);
    expect(summary.principalRepayments).toBe(100000);
    // Operating profit = 300,000 - 80,000 - 5,000 = 215,000 (principal repayment excluded!)
    expect(summary.operatingProfit).toBe(215000);
    // Net cash flow = 300,000 - (80,000 + 100,000 + 5,000) = 115,000 (transfer & reversed excluded!)
    expect(summary.netCashFlow).toBe(115000);
    expect(summary.cashBalance).toBe(75000);
    expect(summary.bankBalance).toBe(450000);
    expect(summary.outstandingLoans).toBe(400000);

    const series = buildMonthlyPerformanceSeries(txs);
    expect(series).toHaveLength(1);
    expect(series[0].operatingProfit).toBe(215000);
    expect(series[0].principalRepayment).toBe(100000);
  });

  it("computes lender ledger statistics accurately", () => {
    const loans: Loan[] = [
      {
        id: "loan-1",
        lender_id: "lnd-1",
        principal_amount: 100000,
        interest_rate: 12,
        disbursement_date: "2026-01-01",
        due_date: null,
        linked_transaction_id: null,
        notes: null,
        created_by: null,
        created_at: "2026-01-01T00:00:00Z",
      },
    ];
    const payments: LoanPayment[] = [
      {
        id: "lp-1",
        lender_id: "lnd-1",
        loan_id: null,
        payment_type: "principal",
        amount: 200000,
        payment_date: "2026-01-08",
        payment_method: "bank_transfer",
        reference_number: null,
        linked_transaction_id: null,
        notes: null,
        idempotency_key: "lp1",
        created_by: null,
        created_at: "2026-01-08T00:00:00Z",
      },
      {
        id: "lp-2",
        lender_id: "lnd-1",
        loan_id: null,
        payment_type: "interest",
        amount: 5000,
        payment_date: "2026-01-09",
        payment_method: "bank_transfer",
        reference_number: null,
        linked_transaction_id: null,
        notes: null,
        idempotency_key: "lp2",
        created_by: null,
        created_at: "2026-01-09T00:00:00Z",
      },
    ];

    const stats = calculateLenderLedgerStats(lenders[0], loans, payments);
    expect(stats.openingBalance).toBe(500000);
    expect(stats.totalCreditReceived).toBe(100000);
    expect(stats.totalPrincipalRepaid).toBe(200000);
    expect(stats.interestPaid).toBe(5000);
    expect(stats.outstandingBalance).toBe(400000);
  });
});
