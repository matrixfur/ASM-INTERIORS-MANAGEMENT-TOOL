import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CreditCard,
  IndianRupee,
  Landmark,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { StatCard } from "@/components/charts/StatCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  buildExpenseBreakdown,
  buildMonthlyPerformanceSeries,
  calculateFinancialSummary,
} from "@/lib/financeAnalytics";
import { formatCurrency } from "@/lib/utils";
import { resolveDateRange, type DateFilterPreset } from "@/services/dashboardService";
import { listAccountTransactions, listFinancialAccounts } from "@/services/financeService";
import { listLenders } from "@/services/lenderService";

const CHART_COLORS = ["#0A1BFF", "#09090C", "#94A3B8", "#3B52FF", "#10B981", "#475569"];

const PRESETS: Array<{ id: DateFilterPreset; label: string }> = [
  { id: "today", label: "Daily" },
  { id: "week", label: "Weekly" },
  { id: "month", label: "Monthly" },
  { id: "year", label: "Yearly" },
  { id: "custom", label: "Custom" },
];

export function FinancialAnalyticsPage() {
  const [preset, setPreset] = useState<DateFilterPreset>("year");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");

  const range = useMemo(
    () => resolveDateRange(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  );

  const { data: transactions = [] } = useQuery({
    queryKey: ["account-transactions", range.from, range.to],
    queryFn: () => listAccountTransactions(range.from, range.to),
  });

  const { data: accounts = [] } = useQuery({
    queryKey: ["financial-accounts"],
    queryFn: listFinancialAccounts,
  });

  const { data: lenders = [] } = useQuery({
    queryKey: ["lenders"],
    queryFn: listLenders,
  });

  const summary = useMemo(
    () => calculateFinancialSummary(transactions, accounts, lenders),
    [transactions, accounts, lenders]
  );

  const monthlySeries = useMemo(
    () => buildMonthlyPerformanceSeries(transactions),
    [transactions]
  );

  const expenseBreakdown = useMemo(
    () => buildExpenseBreakdown(transactions),
    [transactions]
  );

  const lenderChartData = useMemo(
    () =>
      lenders
        .filter((l) => Number(l.current_outstanding_balance) > 0)
        .map((l) => ({
          name: l.company_name,
          outstanding: Number(l.current_outstanding_balance),
        })),
    [lenders]
  );

  const EmptyChart = ({ msg }: { msg: string }) => (
    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
      {msg}
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Financial Analytics</h1>
          <p className="text-xs text-muted-foreground">
            Separates Operating Profit, Cash Flow, Principal Repayments, and Interest Expense.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <Button
              key={p.id}
              size="sm"
              variant={preset === p.id ? "default" : "outline"}
              onClick={() => setPreset(p.id)}
            >
              {p.label}
            </Button>
          ))}
        </div>
      </div>

      {preset === "custom" && (
        <Card className="rounded-2xl">
          <CardContent className="flex flex-wrap items-center gap-3 p-4">
            <Input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="w-40"
            />
            <Input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="w-40"
            />
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          featured
          label="Total Income"
          value={formatCurrency(summary.totalIncome)}
          icon={IndianRupee}
        />
        <StatCard
          label="Operating Expenses"
          value={formatCurrency(summary.operatingExpenses)}
          icon={TrendingDown}
          tone="warning"
          hint={`Interest Expense: ${formatCurrency(summary.interestExpense)}`}
        />
        <StatCard
          label="Operating Profit"
          value={formatCurrency(summary.operatingProfit)}
          icon={TrendingUp}
          tone={summary.operatingProfit >= 0 ? "success" : "danger"}
        />
        <StatCard
          label="Outstanding Loans"
          value={formatCurrency(summary.outstandingLoans)}
          icon={CreditCard}
          tone="danger"
        />
        <StatCard
          label="Principal Repayments"
          value={formatCurrency(summary.principalRepayments)}
          icon={CreditCard}
          tone="default"
          hint="Reduces liability (non-operating)"
        />
        <StatCard
          label="Cash Balance"
          value={formatCurrency(summary.cashBalance)}
          icon={Wallet}
          tone="gold"
        />
        <StatCard
          label="Bank Balance"
          value={formatCurrency(summary.bankBalance)}
          icon={Landmark}
          tone="gold"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>1. Monthly Income vs Expenses</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {monthlySeries.length === 0 ? (
              <EmptyChart msg="No monthly transaction records yet." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} />
                  <Legend />
                  <Bar dataKey="income" name="Income" fill="#0A1BFF" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="operatingExpense" name="Operating Expense" fill="#09090C" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>2. Cash Flow Analysis</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {monthlySeries.length === 0 ? (
              <EmptyChart msg="No cash flow data in selected period." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} />
                  <Legend />
                  <Area
                    type="monotone"
                    dataKey="cashInflow"
                    name="Cash Inflow"
                    stroke="#0A1BFF"
                    fill="#0A1BFF33"
                  />
                  <Area
                    type="monotone"
                    dataKey="cashOutflow"
                    name="Cash Outflow"
                    stroke="#09090C"
                    fill="#09090C22"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>3. Expense Category Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {expenseBreakdown.length === 0 ? (
              <EmptyChart msg="No expense records yet." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={expenseBreakdown}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={45}
                    outerRadius={80}
                    label={(e) => e.name}
                  >
                    {expenseBreakdown.map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: number) => formatCurrency(v)} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>4. Lender-wise Outstanding Balances</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {lenderChartData.length === 0 ? (
              <EmptyChart msg="No outstanding lender balances." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={lenderChartData} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} />
                  <Bar dataKey="outstanding" name="Outstanding" fill="#0A1BFF" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>5. Monthly Loan Repayment Trend</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {monthlySeries.length === 0 ? (
              <EmptyChart msg="No repayment trend data yet." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="principalRepayment"
                    name="Principal Repaid"
                    stroke="#0A1BFF"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="interestExpense"
                    name="Interest Paid"
                    stroke="#09090C"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>6. Income Trend</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {monthlySeries.length === 0 ? (
              <EmptyChart msg="No income data yet." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} />
                  <Area
                    type="monotone"
                    dataKey="income"
                    name="Income"
                    stroke="#0A1BFF"
                    fill="#0A1BFF44"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>7. Profit and Loss Overview</CardTitle>
            <CardDescription>Net Operating Profit after Operating & Interest Expenses</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {monthlySeries.length === 0 ? (
              <EmptyChart msg="No P&L data available." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} />
                  <Bar dataKey="operatingProfit" name="Operating Profit" fill="#0A1BFF" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>8. Monthly Financial Performance</CardTitle>
            <CardDescription>Net Cash Flow vs Operating Profit</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {monthlySeries.length === 0 ? (
              <EmptyChart msg="No performance data available." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number) => formatCurrency(v)} />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="operatingProfit"
                    name="Operating Profit"
                    stroke="#0A1BFF"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="netCashFlow"
                    name="Net Cash Flow"
                    stroke="#10B981"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
