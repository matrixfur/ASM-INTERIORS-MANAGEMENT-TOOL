import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { calculateFinancialSummary, calculateLenderLedgerStats } from "@/lib/financeAnalytics";
import { formatCurrency, formatDate } from "@/lib/utils";
import { listEmployees } from "@/services/employeeService";
import { exportToExcel, exportToPdf, type ExportColumn } from "@/services/exportService";
import { listAccountTransactions, listFinancialAccounts } from "@/services/financeService";
import { listLenderLedger, listLenders } from "@/services/lenderService";
import { listManagers } from "@/services/managerService";
import { listProjects } from "@/services/projectService";
import { listSalaryAccountsOverview } from "@/services/salaryService";
import { useAuthStore } from "@/stores/authStore";

type ReportId =
  | "employees"
  | "salaries"
  | "managers"
  | "orders"
  | "projects"
  | "income"
  | "expenses"
  | "lender_statements"
  | "outstanding_credit"
  | "profit_loss"
  | "cash_flow";

const REPORT_CATALOG: Array<{
  id: ReportId;
  title: string;
  description: string;
  ownerOnly: boolean;
}> = [
  { id: "employees", title: "Employee Report", description: "Workforce directory, designations, and statuses", ownerOnly: false },
  { id: "salaries", title: "Salary Report", description: "Individual salary payouts, advances, and deductions", ownerOnly: false },
  { id: "managers", title: "Manager Report", description: "Manager roster, joining dates, and permissions", ownerOnly: true },
  { id: "orders", title: "Customer Order Report", description: "Customer orders, budgets, and assigned managers", ownerOnly: false },
  { id: "projects", title: "Project Progress Report", description: "Project stages, completion dates, and deadlines", ownerOnly: false },
  { id: "income", title: "Income Report", description: "All customer payments and business income", ownerOnly: true },
  { id: "expenses", title: "Expense Report", description: "Operating expenses, vendor payments, and interest", ownerOnly: true },
  { id: "lender_statements", title: "Lender Statements", description: "Credit received, principal repaid, and interest paid per lender", ownerOnly: true },
  { id: "outstanding_credit", title: "Outstanding Credit Report", description: "Current balances vs credit limits across lenders", ownerOnly: true },
  { id: "profit_loss", title: "Profit & Loss Report", description: "Income vs operating and interest expenses", ownerOnly: true },
  { id: "cash_flow", title: "Cash Flow Statement", description: "Inflows, outflows, and net cash/bank movement", ownerOnly: true },
];

export function ReportsPage() {
  const { profile, hasPermission } = useAuthStore();
  const isOwner = profile?.role === "owner";

  const [fromDate, setFromDate] = useState(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10)
  );
  const [toDate, setToDate] = useState(new Date().toISOString().slice(0, 10));
  const [managerFilter, setManagerFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("");

  const { data: employees = [] } = useQuery({
    queryKey: ["employees", isOwner],
    queryFn: () => listEmployees(isOwner),
    enabled: isOwner || hasPermission("can_view_employees"),
  });

  const { data: salaryData } = useQuery({
    queryKey: ["salary-overview"],
    queryFn: listSalaryAccountsOverview,
    enabled: isOwner || hasPermission("can_view_salaries"),
  });

  const { data: managers = [] } = useQuery({
    queryKey: ["managers"],
    queryFn: listManagers,
    enabled: isOwner,
  });

  const { data: projects = [] } = useQuery({
    queryKey: ["projects"],
    queryFn: listProjects,
  });

  const { data: transactions = [] } = useQuery({
    queryKey: ["account-transactions", fromDate, toDate],
    queryFn: () => listAccountTransactions(fromDate, toDate),
    enabled: isOwner,
  });

  const { data: accounts = [] } = useQuery({
    queryKey: ["financial-accounts"],
    queryFn: listFinancialAccounts,
    enabled: isOwner,
  });

  const { data: lenders = [] } = useQuery({
    queryKey: ["lenders"],
    queryFn: listLenders,
    enabled: isOwner,
  });

  const { data: lenderLedger } = useQuery({
    queryKey: ["lender-ledger"],
    queryFn: () => listLenderLedger(),
    enabled: isOwner,
  });

  const visibleReports = useMemo(
    () =>
      REPORT_CATALOG.filter((r) => {
        if (r.ownerOnly && !isOwner) return false;
        if (r.id === "salaries" && !isOwner && !hasPermission("can_view_salaries")) return false;
        if (r.id === "employees" && !isOwner && !hasPermission("can_view_employees")) return false;
        return true;
      }),
    [isOwner, hasPermission]
  );

  const runExport = (reportId: ReportId, formatType: "excel" | "pdf") => {
    const filteredProjects = projects.filter((p) => {
      if (managerFilter !== "all" && p.assigned_manager_id !== managerFilter) return false;
      return p.order_date >= fromDate && p.order_date <= toDate;
    });

    const activeTx = transactions.filter((t) => {
      if (t.is_reversed || t.reversed_transaction_id) return false;
      if (categoryFilter && !(t.category_name || "").toLowerCase().includes(categoryFilter.toLowerCase())) {
        return false;
      }
      return true;
    });

    const dispatch = <T,>(
      title: string,
      filePrefix: string,
      cols: ExportColumn<T>[],
      rows: T[],
      summary: Array<{ label: string; value: string }> = []
    ) => {
      if (formatType === "excel") {
        exportToExcel(title, filePrefix, cols, rows);
      } else {
        exportToPdf(title, `Period: ${formatDate(fromDate)} to ${formatDate(toDate)}`, filePrefix, cols, rows, summary);
      }
    };

    switch (reportId) {
      case "employees":
        return dispatch(
          "Employee Report",
          "Employee_Report",
          [
            { header: "Emp ID", accessor: (e) => e.employee_code },
            { header: "Name", accessor: (e) => e.full_name },
            { header: "Phone", accessor: (e) => e.phone },
            { header: "Designation", accessor: (e) => e.designation },
            { header: "Type", accessor: (e) => e.employment_type },
            { header: "Status", accessor: (e) => e.status },
          ],
          employees
        );
      case "salaries":
        return dispatch(
          "Salary Payments Report",
          "Salary_Report",
          [
            { header: "Date", accessor: (p) => formatDate(p.payment_date) },
            {
              header: "Employee",
              accessor: (p) =>
                salaryData?.employees.find((e) => e.id === p.employee_id)?.full_name || p.employee_id,
            },
            { header: "Month", accessor: (p) => p.salary_month },
            { header: "Gross", accessor: (p) => formatCurrency(p.amount) },
            { header: "Advance Deducted", accessor: (p) => formatCurrency(p.advance_deducted) },
            { header: "Net Paid", accessor: (p) => formatCurrency(p.net_paid) },
          ],
          (salaryData?.payments ?? []).filter(
            (p) => p.payment_date >= fromDate && p.payment_date <= toDate
          )
        );
      case "managers":
        return dispatch(
          "Manager Report",
          "Manager_Report",
          [
            { header: "Manager ID", accessor: (m) => m.manager_code || "—" },
            { header: "Name", accessor: (m) => m.full_name },
            { header: "Email", accessor: (m) => m.email },
            { header: "Joining Date", accessor: (m) => formatDate(m.joining_date) },
            { header: "Status", accessor: (m) => m.status },
          ],
          managers
        );
      case "orders":
      case "projects":
        return dispatch(
          reportId === "orders" ? "Customer Order Report" : "Project Progress Report",
          reportId === "orders" ? "Orders_Report" : "Projects_Report",
          [
            { header: "Order ID", accessor: (p) => p.order_code },
            { header: "Project", accessor: (p) => p.project_name },
            { header: "Customer", accessor: (p) => p.customer?.full_name || "—" },
            { header: "Manager", accessor: (p) => p.assigned_manager?.full_name || "—" },
            { header: "Status", accessor: (p) => p.current_status },
            { header: "Budget", accessor: (p) => formatCurrency(p.budget) },
            { header: "Expected Date", accessor: (p) => formatDate(p.expected_completion_date) },
          ],
          filteredProjects
        );
      case "income": {
        const rows = activeTx.filter(
          (t) => t.transaction_type === "income" || t.transaction_type === "customer_payment"
        );
        return dispatch(
          "Income Report",
          "Income_Report",
          [
            { header: "Code", accessor: (t) => t.transaction_code },
            { header: "Date", accessor: (t) => formatDate(t.transaction_date) },
            { header: "Description", accessor: (t) => t.description },
            { header: "Account", accessor: (t) => t.financial_account?.account_name || "" },
            { header: "Amount", accessor: (t) => formatCurrency(t.amount) },
          ],
          rows
        );
      }
      case "expenses": {
        const rows = activeTx.filter(
          (t) =>
            t.transaction_type === "operating_expense" ||
            t.transaction_type === "vendor_payment" ||
            t.transaction_type === "interest_payment"
        );
        return dispatch(
          "Expense Report",
          "Expense_Report",
          [
            { header: "Code", accessor: (t) => t.transaction_code },
            { header: "Date", accessor: (t) => formatDate(t.transaction_date) },
            { header: "Type", accessor: (t) => t.transaction_type.replace(/_/g, " ") },
            { header: "Description", accessor: (t) => t.description },
            { header: "Amount", accessor: (t) => formatCurrency(t.amount) },
          ],
          rows
        );
      }
      case "lender_statements":
      case "outstanding_credit":
        return dispatch(
          reportId === "lender_statements" ? "Lender Statements" : "Outstanding Credit Report",
          reportId === "lender_statements" ? "Lender_Statements" : "Outstanding_Credit",
          [
            { header: "Code", accessor: (l) => l.lender_code },
            { header: "Lender", accessor: (l) => l.company_name },
            { header: "Opening", accessor: (l) => formatCurrency(l.opening_outstanding_balance) },
            {
              header: "Credit Drawn",
              accessor: (l) =>
                formatCurrency(
                  calculateLenderLedgerStats(l, lenderLedger?.loans ?? [], lenderLedger?.payments ?? [])
                    .totalCreditReceived
                ),
            },
            {
              header: "Principal Repaid",
              accessor: (l) =>
                formatCurrency(
                  calculateLenderLedgerStats(l, lenderLedger?.loans ?? [], lenderLedger?.payments ?? [])
                    .totalPrincipalRepaid
                ),
            },
            { header: "Outstanding", accessor: (l) => formatCurrency(l.current_outstanding_balance) },
          ],
          lenders
        );
      case "profit_loss": {
        const sum = calculateFinancialSummary(activeTx, accounts, lenders);
        const rows = [
          { line: "Total Operating Income", amount: formatCurrency(sum.totalIncome) },
          { line: "Operating Expenses", amount: formatCurrency(sum.operatingExpenses) },
          { line: "Interest Expense", amount: formatCurrency(sum.interestExpense) },
          { line: "Operating Profit (Loss)", amount: formatCurrency(sum.operatingProfit) },
        ];
        return dispatch(
          "Profit & Loss Statement",
          "Profit_And_Loss",
          [
            { header: "Line Item", accessor: (r) => r.line },
            { header: "Amount", accessor: (r) => r.amount },
          ],
          rows
        );
      }
      case "cash_flow": {
        const sum = calculateFinancialSummary(activeTx, accounts, lenders);
        const rows = [
          { line: "Total Cash & Bank Inflows", amount: formatCurrency(sum.totalInflows) },
          { line: "Total Cash & Bank Outflows", amount: formatCurrency(sum.totalOutflows) },
          { line: "Net Cash Flow", amount: formatCurrency(sum.netCashFlow) },
          { line: "Loan Principal Repayments", amount: formatCurrency(sum.principalRepayments) },
          { line: "Closing Cash Balance", amount: formatCurrency(sum.cashBalance) },
          { line: "Closing Bank Balance", amount: formatCurrency(sum.bankBalance) },
        ];
        return dispatch(
          "Cash Flow Statement",
          "Cash_Flow_Statement",
          [
            { header: "Statement Item", accessor: (r) => r.line },
            { header: "Amount", accessor: (r) => r.amount },
          ],
          rows
        );
      }
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Reports & Branded Exports</h1>
        <p className="text-xs text-muted-foreground">
          Export ASM INTERIORS Excel spreadsheets and branded PDF documents from live database records.
        </p>
      </div>

      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <Label>From Date</Label>
            <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>To Date</Label>
            <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>
          {isOwner && (
            <>
              <div className="space-y-1">
                <Label>Manager Filter</Label>
                <Select value={managerFilter} onValueChange={setManagerFilter}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Managers</SelectItem>
                    {managers.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.full_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Category Filter</Label>
                <Input
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  placeholder="Optional category..."
                />
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visibleReports.map((rep) => (
          <Card key={rep.id} className="flex flex-col justify-between">
            <CardHeader>
              <CardTitle>{rep.title}</CardTitle>
              <CardDescription>{rep.description}</CardDescription>
            </CardHeader>
            <CardContent className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                className="flex-1"
                onClick={() => runExport(rep.id, "excel")}
              >
                <FileSpreadsheet className="h-4 w-4" />
                Excel
              </Button>
              <Button
                size="sm"
                className="flex-1"
                onClick={() => runExport(rep.id, "pdf")}
              >
                <Download className="h-4 w-4" />
                PDF
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
