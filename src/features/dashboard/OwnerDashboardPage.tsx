import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  addDays,
  format,
  startOfWeek,
} from "date-fns";
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardPlus,
  CreditCard,
  FolderKanban,
  IndianRupee,
  Plus,
  ShieldCheck,
  TrendingDown,
  UserCheck,
  Users,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { StatCard } from "@/components/charts/StatCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  fetchOwnerDashboardData,
  resolveDateRange,
  type DateFilterPreset,
} from "@/services/dashboardService";
import { buildMonthlyPerformanceSeries } from "@/lib/financeAnalytics";
import { formatCurrency, formatDate, formatDateTime, getInitials } from "@/lib/utils";
import type { AccountTransaction } from "@/types/database";

const PRESETS: Array<{ id: DateFilterPreset; label: string }> = [
  { id: "today", label: "Today" },
  { id: "week", label: "This Week" },
  { id: "month", label: "This Month" },
  { id: "year", label: "This Year" },
  { id: "custom", label: "Custom" },
];

const DONUT_COLORS = ["#0A1BFF", "#09090C", "#CBD5E1", "#3B52FF", "#475569", "#94A3B8"];

export function OwnerDashboardPage() {
  const navigate = useNavigate();
  const [preset, setPreset] = useState<DateFilterPreset>("month");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [chartMetric, setChartMetric] = useState<"income" | "operatingExpense">("income");
  const [weekAnchor, setWeekAnchor] = useState<Date>(() => new Date());
  const [selectedDayStr, setSelectedDayStr] = useState<string>(() =>
    format(new Date(), "yyyy-MM-dd")
  );

  const range = useMemo(
    () => resolveDateRange(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  );

  const { data, isLoading } = useQuery({
    queryKey: ["owner-dashboard", range.from, range.to],
    queryFn: () => fetchOwnerDashboardData(range.from, range.to),
  });

  const chartSeries = useMemo(
    () =>
      buildMonthlyPerformanceSeries((data?.allTransactions ?? []) as unknown as AccountTransaction[]),
    [data?.allTransactions]
  );

  const projectStageMix = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of data?.allProjects ?? []) {
      const key = p.current_status || "New Order";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const total = (data?.allProjects ?? []).length || 1;
    return Array.from(counts.entries())
      .map(([name, value]) => ({
        name,
        value,
        pct: Math.round((value / total) * 100),
      }))
      .sort((a, b) => b.value - a.value);
  }, [data?.allProjects]);

  const weekDays = useMemo(() => {
    const start = startOfWeek(weekAnchor, { weekStartsOn: 1 });
    return Array.from({ length: 7 }).map((_, idx) => {
      const d = addDays(start, idx);
      return {
        dateStr: format(d, "yyyy-MM-dd"),
        dayName: format(d, "EEE"),
        dayNum: format(d, "d"),
      };
    });
  }, [weekAnchor]);

  const kpis = data?.kpis;

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            ASM INTERIORS Dashboard
          </h1>
          <p className="text-xs text-muted-foreground">
            Real-time operational & financial overview ({formatDate(range.from)} – {formatDate(range.to)})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 rounded-full border border-border bg-card p-1">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  preset === p.id
                    ? "bg-cobalt-600 text-white shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <Button
            onClick={() => navigate("/owner/reports")}
            className="rounded-full bg-cobalt-600 text-white hover:bg-cobalt-500 shadow-sm shadow-cobalt-600/25"
          >
            <Plus className="h-4 w-4" />
            Export Report
          </Button>
        </div>
      </div>

      {preset === "custom" && (
        <Card className="rounded-2xl">
          <CardContent className="flex flex-wrap items-center gap-3 p-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">From</span>
              <Input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="w-40"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">To</span>
              <Input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="w-40"
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main Layout mirroring Reference: 2/3 Left Workspace + 1/3 Right Insights */}
      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-3">
            {/* Left 2/3 Column: 3 KPI Cards (2 white + 1 featured cobalt) + Main Blue Gradient AreaChart + Calendar Strip */}
            <div className="space-y-5 lg:col-span-2">
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard
                  label="Total Employees"
                  value={kpis?.totalEmployees ?? 0}
                  icon={Users}
                  tone="default"
                  hint={`${kpis?.activeEmployees ?? 0} active workforce`}
                />
                <StatCard
                  label="Active Projects"
                  value={kpis?.activeProjects ?? 0}
                  icon={FolderKanban}
                  tone="gold"
                  hint={`${kpis?.completedProjects ?? 0} completed`}
                />
                <StatCard
                  featured
                  label="Total Income"
                  value={formatCurrency(kpis?.totalIncome ?? 0)}
                  icon={IndianRupee}
                  hint={`Expenses: ${formatCurrency(kpis?.totalOperatingExpenses ?? 0)}`}
                />
              </div>

              {/* Smooth Cobalt Blue Area Chart */}
              <Card className="rounded-2xl">
                <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between pb-2">
                  <div>
                    <CardTitle>Financial Growth</CardTitle>
                    <CardDescription>
                      Monthly {chartMetric === "income" ? "Income" : "Operating Expenses"} trend
                    </CardDescription>
                  </div>
                  <div className="inline-flex rounded-full border border-border bg-muted p-1">
                    <button
                      type="button"
                      onClick={() => setChartMetric("income")}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        chartMetric === "income"
                          ? "bg-cobalt-600 text-white"
                          : "text-muted-foreground"
                      }`}
                    >
                      Income
                    </button>
                    <button
                      type="button"
                      onClick={() => setChartMetric("operatingExpense")}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        chartMetric === "operatingExpense"
                          ? "bg-cobalt-600 text-white"
                          : "text-muted-foreground"
                      }`}
                    >
                      Expenses
                    </button>
                  </div>
                </CardHeader>
                <CardContent className="h-64">
                  {chartSeries.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                      No financial transactions recorded in this date range yet.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartSeries}>
                        <defs>
                          <linearGradient id="asmCobaltFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#0A1BFF" stopOpacity={0.75} />
                            <stop offset="100%" stopColor="#0A1BFF" stopOpacity={0.04} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                        <Tooltip
                          formatter={(value: number) => formatCurrency(value)}
                          contentStyle={{
                            backgroundColor: "#09090C",
                            borderColor: "#1A1A21",
                            borderRadius: "10px",
                            color: "#FFFFFF",
                            fontSize: "12px",
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey={chartMetric}
                          name={chartMetric === "income" ? "Income" : "Operating Expenses"}
                          stroke="#0A1BFF"
                          strokeWidth={2.5}
                          fill="url(#asmCobaltFill)"
                          activeDot={{ r: 5, fill: "#0A1BFF", stroke: "#FFFFFF", strokeWidth: 2 }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </CardContent>
              </Card>

              {/* Interactive Week Strip matching Reference Calendar */}
              <Card className="rounded-2xl">
                <CardContent className="p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-foreground">
                      {format(weekAnchor, "MMMM yyyy")}
                    </h3>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setWeekAnchor((d) => addDays(d, -7))}
                        className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-label="Previous week"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setWeekAnchor((d) => addDays(d, 7))}
                        className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-label="Next week"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-7 gap-2 text-center">
                    {weekDays.map((day) => {
                      const active = day.dateStr === selectedDayStr;
                      return (
                        <button
                          key={day.dateStr}
                          type="button"
                          onClick={() => setSelectedDayStr(day.dateStr)}
                          className="flex flex-col items-center gap-1 py-1"
                        >
                          <span className="text-[11px] font-medium text-muted-foreground">
                            {day.dayName}
                          </span>
                          <span
                            className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold transition ${
                              active
                                ? "bg-cobalt-600 text-white shadow-sm shadow-cobalt-600/35"
                                : "text-foreground hover:bg-muted"
                            }`}
                          >
                            {day.dayNum}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Right 1/3 Column: Donut Chart + Horizontal Progress Bars */}
            <div className="space-y-5">
              <Card className="rounded-2xl">
                <CardHeader className="pb-2">
                  <CardTitle>Projects by Stage</CardTitle>
                  <CardDescription>Live workflow mix</CardDescription>
                </CardHeader>
                <CardContent>
                  {projectStageMix.length === 0 ? (
                    <div className="flex h-48 items-center justify-center text-xs text-muted-foreground">
                      No projects created yet.
                    </div>
                  ) : (
                    <div className="flex items-center gap-3">
                      <div className="relative h-40 w-40 shrink-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={projectStageMix}
                              dataKey="value"
                              nameKey="name"
                              innerRadius={44}
                              outerRadius={66}
                              paddingAngle={2}
                            >
                              {projectStageMix.map((_, idx) => (
                                <Cell key={idx} fill={DONUT_COLORS[idx % DONUT_COLORS.length]} />
                              ))}
                            </Pie>
                            <Tooltip />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                          <span className="text-[10px] text-muted-foreground">Total</span>
                          <span className="text-lg font-bold text-foreground">
                            {(data?.allProjects ?? []).length}
                          </span>
                        </div>
                      </div>

                      <div className="min-w-0 flex-1 space-y-2">
                        {projectStageMix.slice(0, 4).map((item, idx) => (
                          <div key={item.name} className="flex items-center gap-2 text-xs">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-xs"
                              style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                            />
                            <span className="truncate text-muted-foreground">{item.name}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card className="rounded-2xl">
                <CardHeader className="pb-3">
                  <CardTitle>Workflow Progress</CardTitle>
                  <CardDescription>Share of projects per stage</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3.5">
                  {projectStageMix.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No stage data available.
                    </p>
                  ) : (
                    projectStageMix.slice(0, 5).map((item, idx) => (
                      <div key={item.name} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="truncate font-medium text-foreground">{item.name}</span>
                          <span className="font-semibold text-muted-foreground">{item.pct}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${item.pct}%`,
                              backgroundColor: idx === 0 ? "#0A1BFF" : idx === 1 ? "#09090C" : "#64748B",
                            }}
                          />
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </div>

          {/* Complete 12-KPI Coverage Strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Active Employees" value={kpis?.activeEmployees ?? 0} icon={UserCheck} tone="success" />
            <StatCard label="Total Managers" value={kpis?.totalManagers ?? 0} icon={ShieldCheck} tone="gold" />
            <StatCard label="New Orders" value={kpis?.newOrders ?? 0} icon={ClipboardPlus} tone="default" />
            <StatCard label="Projects In Progress" value={kpis?.projectsInProgress ?? 0} icon={Briefcase} tone="gold" />
            <StatCard label="Completed Projects" value={kpis?.completedProjects ?? 0} icon={CheckCircle2} tone="success" />
            <StatCard
              label="Delayed Projects"
              value={kpis?.delayedProjects ?? 0}
              icon={AlertCircle}
              tone={(kpis?.delayedProjects ?? 0) > 0 ? "danger" : "default"}
            />
            <StatCard
              label="Pending Requests"
              value={kpis?.pendingEmployeeRequests ?? 0}
              icon={UserCheck}
              tone={(kpis?.pendingEmployeeRequests ?? 0) > 0 ? "warning" : "default"}
            />
            <StatCard
              label="Outstanding Lenders"
              value={formatCurrency(kpis?.outstandingLenderBalance ?? 0)}
              icon={CreditCard}
              tone="danger"
            />
            <StatCard
              label="Operating Expenses"
              value={formatCurrency(kpis?.totalOperatingExpenses ?? 0)}
              icon={TrendingDown}
              tone="warning"
            />
          </div>
        </>
      )}

      {/* Bottom Operational & Financial Activity Cards */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="rounded-2xl">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle>Recent Orders</CardTitle>
              <CardDescription>Latest customer projects</CardDescription>
            </div>
            <button
              type="button"
              onClick={() => navigate("/owner/orders")}
              className="text-xs font-semibold text-cobalt-600 hover:underline dark:text-cobalt-400"
            >
              View All →
            </button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {(data?.recentOrders ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No orders yet.</p>
            ) : (
              data?.recentOrders.map((ord: any) => (
                <div
                  key={ord.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border/70 p-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cobalt-600/10 text-[11px] font-bold text-cobalt-600 dark:text-cobalt-400">
                      {getInitials(ord.customer?.full_name || ord.project_name)}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold">
                        {ord.customer?.full_name || ord.project_name}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {ord.order_code} • {formatCurrency(ord.budget)}
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant={
                      ord.current_status === "Completed"
                        ? "success"
                        : ord.current_status === "New Order"
                        ? "warning"
                        : "info"
                    }
                  >
                    {ord.current_status}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle>Live Project Updates</CardTitle>
              <CardDescription>Real-time manager updates</CardDescription>
            </div>
            <button
              type="button"
              onClick={() => navigate("/owner/projects")}
              className="text-xs font-semibold text-cobalt-600 hover:underline dark:text-cobalt-400"
            >
              View All →
            </button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {(data?.recentUpdates ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No project updates yet.</p>
            ) : (
              data?.recentUpdates.slice(0, 5).map((upd: any) => (
                <div key={upd.id} className="rounded-xl border border-border/70 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold">
                      {upd.project?.order_code} • {upd.project?.project_name}
                    </span>
                    <Badge variant="info">{upd.new_status}</Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {upd.updater?.full_name || "Manager"} • {formatDateTime(upd.created_at)}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle>Approvals & Transactions</CardTitle>
              <CardDescription>Pending requests & recent cashflow</CardDescription>
            </div>
            <button
              type="button"
              onClick={() => navigate("/owner/accounts")}
              className="text-xs font-semibold text-cobalt-600 hover:underline dark:text-cobalt-400"
            >
              Ledger →
            </button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {(data?.pendingRequests ?? []).slice(0, 2).map((req: any) => (
              <div
                key={req.id}
                className="flex items-center justify-between rounded-xl border border-cobalt-600/30 bg-cobalt-600/5 p-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold">{req.employee_name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {req.request_type} request • {req.requester?.full_name || "Manager"}
                  </p>
                </div>
                <Badge variant="warning">Pending</Badge>
              </div>
            ))}

            {(data?.recentTransactions ?? []).slice(0, 4).map((tx: any) => (
              <div
                key={tx.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-border/70 p-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium">{tx.description}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {tx.transaction_code} • {formatDate(tx.transaction_date)}
                  </p>
                </div>
                <span
                  className={`text-xs font-bold ${
                    tx.direction === "inflow"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : tx.direction === "outflow"
                      ? "text-cobalt-600 dark:text-cobalt-400"
                      : "text-muted-foreground"
                  }`}
                >
                  {tx.direction === "inflow" ? "+" : tx.direction === "outflow" ? "-" : ""}
                  {formatCurrency(tx.amount)}
                </span>
              </div>
            ))}

            {(data?.pendingRequests ?? []).length === 0 &&
              (data?.recentTransactions ?? []).length === 0 && (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No pending approvals or recent transactions.
                </p>
              )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
