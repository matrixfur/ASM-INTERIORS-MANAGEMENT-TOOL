import type { AccountTransaction, FinancialAccount, Lender, Loan, LoanPayment } from "@/types/database";

export interface FinancialSummary {
  totalIncome: number;
  operatingExpenses: number;
  interestExpense: number;
  operatingProfit: number;
  totalInflows: number;
  totalOutflows: number;
  netCashFlow: number;
  principalRepayments: number;
  loansReceived: number;
  cashBalance: number;
  bankBalance: number;
  outstandingLoans: number;
}

/**
 * Pure accounting engine enforcing ASM INTERIORS financial rules:
 * - Principal repayments reduce cash/bank & loan liability, NOT operating expense.
 * - Interest payments are counted separately as interest expense (and deducted from operating profit).
 * - Internal bank/cash transfers are excluded from income, operating expenses, and net cash flow.
 * - Reversed transactions and their compensating reversal entries are excluded from active totals.
 */
export function calculateFinancialSummary(
  transactions: AccountTransaction[],
  accounts: FinancialAccount[],
  lenders: Lender[]
): FinancialSummary {
  const activeTx = transactions.filter(
    (tx) => !tx.is_reversed && !tx.reversed_transaction_id
  );

  let totalIncome = 0;
  let operatingExpenses = 0;
  let interestExpense = 0;
  let principalRepayments = 0;
  let loansReceived = 0;
  let totalInflows = 0;
  let totalOutflows = 0;

  for (const tx of activeTx) {
    const amount = Number(tx.amount || 0);
    if (tx.direction === "transfer") {
      continue;
    }

    if (tx.direction === "inflow") {
      totalInflows += amount;
    } else if (tx.direction === "outflow") {
      totalOutflows += amount;
    }

    switch (tx.transaction_type) {
      case "income":
      case "customer_payment":
        totalIncome += amount;
        break;
      case "operating_expense":
      case "vendor_payment":
        operatingExpenses += amount;
        break;
      case "interest_payment":
        interestExpense += amount;
        break;
      case "loan_repayment":
        principalRepayments += amount;
        break;
      case "loan_received":
        loansReceived += amount;
        break;
      default:
        if (tx.direction === "inflow") totalIncome += amount;
        else if (tx.direction === "outflow") operatingExpenses += amount;
        break;
    }
  }

  const operatingProfit = totalIncome - operatingExpenses - interestExpense;
  const netCashFlow = totalInflows - totalOutflows;

  const cashBalance = accounts
    .filter((a) => a.account_type === "cash" && a.is_active)
    .reduce((sum, a) => sum + Number(a.current_balance || 0), 0);

  const bankBalance = accounts
    .filter((a) => a.account_type === "bank" && a.is_active)
    .reduce((sum, a) => sum + Number(a.current_balance || 0), 0);

  const outstandingLoans = lenders
    .filter((l) => l.is_active)
    .reduce((sum, l) => sum + Number(l.current_outstanding_balance || 0), 0);

  return {
    totalIncome,
    operatingExpenses,
    interestExpense,
    operatingProfit,
    totalInflows,
    totalOutflows,
    netCashFlow,
    principalRepayments,
    loansReceived,
    cashBalance,
    bankBalance,
    outstandingLoans,
  };
}

export function buildMonthlyPerformanceSeries(transactions: AccountTransaction[]) {
  const activeTx = transactions.filter(
    (tx) => !tx.is_reversed && !tx.reversed_transaction_id && tx.direction !== "transfer"
  );

  const buckets = new Map<
    string,
    {
      month: string;
      income: number;
      operatingExpense: number;
      interestExpense: number;
      principalRepayment: number;
      cashInflow: number;
      cashOutflow: number;
      netCashFlow: number;
      operatingProfit: number;
    }
  >();

  for (const tx of activeTx) {
    const month = tx.transaction_date.slice(0, 7);
    const current = buckets.get(month) ?? {
      month,
      income: 0,
      operatingExpense: 0,
      interestExpense: 0,
      principalRepayment: 0,
      cashInflow: 0,
      cashOutflow: 0,
      netCashFlow: 0,
      operatingProfit: 0,
    };

    const amt = Number(tx.amount || 0);
    if (tx.direction === "inflow") current.cashInflow += amt;
    if (tx.direction === "outflow") current.cashOutflow += amt;

    if (tx.transaction_type === "income" || tx.transaction_type === "customer_payment") {
      current.income += amt;
    } else if (tx.transaction_type === "operating_expense" || tx.transaction_type === "vendor_payment") {
      current.operatingExpense += amt;
    } else if (tx.transaction_type === "interest_payment") {
      current.interestExpense += amt;
    } else if (tx.transaction_type === "loan_repayment") {
      current.principalRepayment += amt;
    } else if (tx.transaction_type !== "loan_received") {
      if (tx.direction === "inflow") current.income += amt;
      if (tx.direction === "outflow") current.operatingExpense += amt;
    }

    current.netCashFlow = current.cashInflow - current.cashOutflow;
    current.operatingProfit =
      current.income - current.operatingExpense - current.interestExpense;
    buckets.set(month, current);
  }

  return Array.from(buckets.values()).sort((a, b) => a.month.localeCompare(b.month));
}

export function buildExpenseBreakdown(transactions: AccountTransaction[]) {
  const activeTx = transactions.filter(
    (tx) =>
      !tx.is_reversed &&
      !tx.reversed_transaction_id &&
      (tx.transaction_type === "operating_expense" ||
        tx.transaction_type === "vendor_payment" ||
        tx.transaction_type === "interest_payment")
  );

  const map = new Map<string, number>();
  for (const tx of activeTx) {
    const label = tx.category_name || tx.transaction_type.replace(/_/g, " ");
    map.set(label, (map.get(label) ?? 0) + Number(tx.amount || 0));
  }

  return Array.from(map.entries())
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);
}

export function calculateLenderLedgerStats(
  lender: Lender,
  loans: Loan[],
  payments: LoanPayment[]
) {
  const totalCreditReceived = loans
    .filter((l) => l.lender_id === lender.id)
    .reduce((sum, l) => sum + Number(l.principal_amount || 0), 0);

  const lenderPayments = payments.filter((p) => p.lender_id === lender.id);
  const totalPrincipalRepaid = lenderPayments
    .filter((p) => p.payment_type === "principal")
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const interestPaid = lenderPayments
    .filter((p) => p.payment_type === "interest")
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  return {
    openingBalance: Number(lender.opening_outstanding_balance || 0),
    totalCreditReceived,
    totalPrincipalRepaid,
    interestPaid,
    outstandingBalance: Number(lender.current_outstanding_balance || 0),
  };
}
