import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { addDays, format, parseISO } from "date-fns";
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  HandCoins,
  Pencil,
  Plus,
  Settings2,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  calculatePaymentAndOverpayment,
  getWeekBounds,
  summarizeEmployeeMonthAttendance,
  summarizeEmployeePeriodAttendance,
} from "@/lib/attendanceUtils";
import { salaryAdvanceSchema, salaryPaymentSchema } from "@/lib/validations";
import { formatCurrency, formatDate } from "@/lib/utils";
import { exportToExcel, exportToPdf } from "@/services/exportService";
import {
  clearEmployeeAdvanceHistory,
  deleteSalaryAdvance,
  deleteSalaryAdvanceRepayment,
  deleteSalaryPayment,
  listSalaryAccountsOverview,
  recordSalaryAdvance,
  recordSalaryDeduction,
  recordSalaryPayment,
  settleEmployeeAdvance,
  updateSalaryAdvance,
  upsertEmployeeSalarySettings,
} from "@/services/salaryService";
import { useAuthStore } from "@/stores/authStore";
import type { Employee, PaymentMethod, SalaryAdvance } from "@/types/database";
import type { z } from "zod";

type PaymentForm = z.infer<typeof salaryPaymentSchema>;
type AdvanceForm = z.infer<typeof salaryAdvanceSchema>;

export function SalariesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { profile, hasPermission } = useAuthStore();
  const canManage = profile?.role === "owner" || hasPermission("can_manage_salaries");
  const basePath = profile?.role === "owner" ? "/owner" : "/manager";

  const todayStr = format(new Date(), "yyyy-MM-dd");
  const [cycleMode, setCycleMode] = useState<"weekly" | "monthly">("weekly");
  const [weekAnchor, setWeekAnchor] = useState(todayStr);
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), "yyyy-MM"));
  const [search, setSearch] = useState("");
  const [payOpen, setPayOpen] = useState(false);
  const [payExpectedSalary, setPayExpectedSalary] = useState<number>(0);
  const [advOpen, setAdvOpen] = useState(false);
  const [dedOpen, setDedOpen] = useState(false);

  // Direct advance settlement modal
  const [settleTarget, setSettleTarget] = useState<{
    employee: Employee;
    openAdvance: number;
  } | null>(null);
  const [settleAmount, setSettleAmount] = useState("");
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>("cash");
  const [settleRef, setSettleRef] = useState("");
  const [settleRemarks, setSettleRemarks] = useState("");

  // Manage / Edit / Delete Labour Advance & Settlements
  const [advSearch, setAdvSearch] = useState("");
  const [advStatusFilter, setAdvStatusFilter] = useState<"all" | "open" | "settled">("all");
  const [editAdvTarget, setEditAdvTarget] = useState<SalaryAdvance | null>(null);
  const [editAdvAmount, setEditAdvAmount] = useState("");
  const [editAdvRemaining, setEditAdvRemaining] = useState("");
  const [editAdvDate, setEditAdvDate] = useState(todayStr);
  const [editAdvMethod, setEditAdvMethod] = useState<PaymentMethod>("cash");
  const [editAdvRef, setEditAdvRef] = useState("");
  const [editAdvRemarks, setEditAdvRemarks] = useState("");
  const [deleteAdvTarget, setDeleteAdvTarget] = useState<{
    kind: "advance" | "repayment" | "salary_payment" | "clear_all";
    id: string;
    label: string;
    amount: number;
  } | null>(null);

  const [rateEmployee, setRateEmployee] = useState<Employee | null>(null);
  const [rateType, setRateType] = useState<"daily" | "monthly">("monthly");
  const [rateAmount, setRateAmount] = useState("0");
  const [dedEmpId, setDedEmpId] = useState("");
  const [dedAmount, setDedAmount] = useState("");
  const [dedReason, setDedReason] = useState("");

  const week = useMemo(() => getWeekBounds(weekAnchor), [weekAnchor]);

  const { data, isLoading } = useQuery({
    queryKey: ["salary-overview"],
    queryFn: listSalaryAccountsOverview,
  });

  const employees = (data?.employees ?? []) as Employee[];
  const payments = data?.payments ?? [];
  const advances = data?.advances ?? [];
  const repayments = data?.repayments ?? [];
  const deductions = data?.deductions ?? [];
  const attendance = data?.attendance ?? [];

  const accountRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees
      .filter(
        (e) =>
          !q ||
          e.full_name.toLowerCase().includes(q) ||
          e.employee_code.toLowerCase().includes(q) ||
          e.designation.toLowerCase().includes(q)
      )
      .map((emp) => {
        const openAdvance = advances
          .filter((a) => a.employee_id === emp.id)
          .reduce((sum, a) => sum + Number(a.remaining_amount || 0), 0);

        const shiftSummary =
          cycleMode === "weekly"
            ? summarizeEmployeePeriodAttendance(attendance, emp.id, week.weekStart, week.weekEnd)
            : summarizeEmployeeMonthAttendance(attendance, emp.id, selectedMonth);

        const periodPayments = payments.filter((p) => {
          if (p.employee_id !== emp.id) return false;
          if (cycleMode === "weekly") {
            if (p.period_start && p.period_end) {
              return p.period_start === week.weekStart && p.period_end === week.weekEnd;
            }
            return p.payment_date >= week.weekStart && p.payment_date <= week.weekEnd;
          }
          return p.salary_month === selectedMonth;
        });

        const settledThisPeriod = periodPayments.reduce(
          (sum, p) => sum + Number(p.amount || 0),
          0
        );
        const cashPaidThisPeriod = periodPayments.reduce(
          (sum, p) => sum + Number(p.net_paid || 0),
          0
        );

        const periodDeductions = deductions
          .filter((d) => {
            if (d.employee_id !== emp.id) return false;
            if (cycleMode === "weekly") {
              return d.deduction_date >= week.weekStart && d.deduction_date <= week.weekEnd;
            }
            return d.salary_month === selectedMonth;
          })
          .reduce((sum, d) => sum + Number(d.amount || 0), 0);

        const accruedSalary =
          emp.salary_type === "daily"
            ? shiftSummary.totalEarned
            : cycleMode === "weekly"
            ? shiftSummary.totalEarned > 0
              ? shiftSummary.totalEarned
              : Math.round((Number(emp.salary_amount) / 4) * 100) / 100
            : Number(emp.salary_amount);

        const pendingSalary = Math.max(0, accruedSalary - settledThisPeriod - periodDeductions);

        return {
          employee: emp,
          openAdvance,
          totalShifts: shiftSummary.totalShifts,
          shiftEarned: shiftSummary.totalEarned,
          accruedSalary,
          periodDeductions,
          settledThisPeriod,
          cashPaidThisPeriod,
          pendingSalary,
        };
      });
  }, [
    employees,
    payments,
    advances,
    deductions,
    attendance,
    cycleMode,
    week.weekStart,
    week.weekEnd,
    selectedMonth,
    search,
  ]);

  const payForm = useForm<PaymentForm>({
    resolver: zodResolver(salaryPaymentSchema),
    defaultValues: {
      employee_id: "",
      salary_month: selectedMonth,
      amount: 0,
      advance_deducted: 0,
      additional_deductions: 0,
      payment_date: todayStr,
      payment_method: "cash",
      reference_number: "",
      remarks: "",
    },
  });

  const advForm = useForm<AdvanceForm>({
    resolver: zodResolver(salaryAdvanceSchema),
    defaultValues: {
      employee_id: "",
      amount: 0,
      advance_date: todayStr,
      payment_method: "cash",
      reference_number: "",
      remarks: "",
    },
  });

  const watchPayEmpId = payForm.watch("employee_id");
  const watchCashPaid = Number(payForm.watch("amount") || 0);
  const watchAdvDed = Number(payForm.watch("advance_deducted") || 0);
  const watchAddDed = Number(payForm.watch("additional_deductions") || 0);

  const selectedEmpOpenAdvance = useMemo(() => {
    if (!watchPayEmpId) return 0;
    return advances
      .filter((a) => a.employee_id === watchPayEmpId)
      .reduce((s, a) => s + Number(a.remaining_amount || 0), 0);
  }, [advances, watchPayEmpId]);

  const overpaymentPreview = useMemo(
    () =>
      calculatePaymentAndOverpayment(
        payExpectedSalary,
        watchAdvDed,
        watchAddDed,
        watchCashPaid
      ),
    [payExpectedSalary, watchAdvDed, watchAddDed, watchCashPaid]
  );

  const payMutation = useMutation({
    mutationFn: (vals: PaymentForm) =>
      recordSalaryPayment({
        ...vals,
        pay_period_type: cycleMode,
        period_start: cycleMode === "weekly" ? week.weekStart : undefined,
        period_end: cycleMode === "weekly" ? week.weekEnd : undefined,
        expected_salary: payExpectedSalary > 0 ? payExpectedSalary : undefined,
      }),
    onSuccess: (saved) => {
      const extra = Number(saved.overpaid_to_advance || 0);
      toast.success(
        extra > 0
          ? `Salary paid & added to Accounts Expenses! Extra ${formatCurrency(extra)} converted to Advance.`
          : "Salary payment recorded & automatically updated in Accounts → Expenses."
      );
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
      queryClient.invalidateQueries({ queryKey: ["account-transactions"] });
      queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      payForm.reset();
      setPayOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Payment failed"),
  });

  const advMutation = useMutation({
    mutationFn: (vals: AdvanceForm) => recordSalaryAdvance(vals, profile!.id),
    onSuccess: () => {
      toast.success("Advance paid to labour and recorded in Accounts → Expenses.");
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
      queryClient.invalidateQueries({ queryKey: ["account-transactions"] });
      queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      advForm.reset();
      setAdvOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Advance failed"),
  });

  const updateAdvMutation = useMutation({
    mutationFn: () =>
      updateSalaryAdvance({
        advance_id: editAdvTarget!.id,
        amount: Number(editAdvAmount),
        remaining_amount: Number(editAdvRemaining),
        advance_date: editAdvDate,
        payment_method: editAdvMethod,
        reference_number: editAdvRef || undefined,
        remarks: editAdvRemarks || undefined,
      }),
    onSuccess: () => {
      toast.success("Labour advance payment updated.");
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
      queryClient.invalidateQueries({ queryKey: ["account-transactions"] });
      queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      setEditAdvTarget(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to update advance"),
  });

  const deleteAdvOrRepaymentMutation = useMutation({
    mutationFn: async () => {
      if (!deleteAdvTarget) return;
      if (deleteAdvTarget.kind === "advance") {
        await deleteSalaryAdvance(deleteAdvTarget.id);
      } else if (deleteAdvTarget.kind === "repayment") {
        await deleteSalaryAdvanceRepayment(deleteAdvTarget.id);
      } else if (deleteAdvTarget.kind === "salary_payment") {
        await deleteSalaryPayment(deleteAdvTarget.id);
      } else if (deleteAdvTarget.kind === "clear_all") {
        await clearEmployeeAdvanceHistory(deleteAdvTarget.id);
      }
    },
    onSuccess: () => {
      toast.success(
        deleteAdvTarget?.kind === "clear_all"
          ? "Employee advance history deleted and balances restored."
          : deleteAdvTarget?.kind === "advance"
          ? "Advance deleted and balances restored."
          : deleteAdvTarget?.kind === "salary_payment"
          ? "Salary payout history deleted and balances restored."
          : "Settlement deleted and employee advance balance restored."
      );
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
      queryClient.invalidateQueries({ queryKey: ["account-transactions"] });
      queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      setDeleteAdvTarget(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Delete failed"),
  });

  const settleMutation = useMutation({
    mutationFn: () =>
      settleEmployeeAdvance({
        employee_id: settleTarget!.employee.id,
        amount: Number(settleAmount),
        repayment_date: todayStr,
        payment_method: settleMethod,
        reference_number: settleRef || undefined,
        remarks: settleRemarks || undefined,
      }),
    onSuccess: () => {
      toast.success("Employee advance settled successfully.");
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
      setSettleTarget(null);
      setSettleAmount("");
      setSettleRef("");
      setSettleRemarks("");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Settlement failed"),
  });

  const dedMutation = useMutation({
    mutationFn: () =>
      recordSalaryDeduction(
        {
          employee_id: dedEmpId,
          salary_month: cycleMode === "weekly" ? week.weekEnd.slice(0, 7) : selectedMonth,
          amount: Number(dedAmount),
          reason: dedReason,
          deduction_date: todayStr,
        },
        profile!.id
      ),
    onSuccess: () => {
      toast.success("Deduction recorded.");
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
      setDedOpen(false);
      setDedAmount("");
      setDedReason("");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Deduction failed"),
  });

  const handleSaveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rateEmployee) return;
    try {
      await upsertEmployeeSalarySettings(
        rateEmployee.id,
        {
          salary_type: rateType,
          base_rate: Number(rateAmount),
          effective_from: todayStr,
        },
        profile!.id
      );
      toast.success("Employee salary settings updated.");
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      setRateEmployee(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update rate");
    }
  };

  const periodTag = cycleMode === "weekly" ? week.label : selectedMonth;

  const handleExportExcel = () => {
    exportToExcel(
      `Salary_${cycleMode}`,
      `Salary_Statement_${cycleMode}`,
      [
        { header: "Employee ID", accessor: (r) => r.employee.employee_code },
        { header: "Name", accessor: (r) => r.employee.full_name },
        { header: "Salary Type", accessor: (r) => r.employee.salary_type },
        { header: "Base Rate (INR)", accessor: (r) => Number(r.employee.salary_amount) },
        { header: "Shifts", accessor: (r) => r.totalShifts },
        { header: "Accrued Salary (INR)", accessor: (r) => r.accruedSalary },
        { header: "Open Advance (INR)", accessor: (r) => r.openAdvance },
        { header: "Deductions (INR)", accessor: (r) => r.periodDeductions },
        { header: "Paid (INR)", accessor: (r) => r.cashPaidThisPeriod },
        { header: "Pending (INR)", accessor: (r) => r.pendingSalary },
      ],
      accountRows
    );
  };

  const handleExportPdf = () => {
    exportToPdf(
      `${cycleMode === "weekly" ? "Weekend Payroll Statement" : "Monthly Salary Statement"} (${periodTag})`,
      "ASM INTERIORS Salary Accounts, Shift Wages, Advances & Payouts",
      `Salary_Statement_${cycleMode}`,
      [
        { header: "Emp ID", accessor: (r) => r.employee.employee_code },
        { header: "Employee", accessor: (r) => r.employee.full_name },
        { header: "Shifts", accessor: (r) => r.totalShifts },
        { header: "Accrued", accessor: (r) => formatCurrency(r.accruedSalary) },
        { header: "Open Advance", accessor: (r) => formatCurrency(r.openAdvance) },
        { header: "Paid", accessor: (r) => formatCurrency(r.cashPaidThisPeriod) },
        { header: "Pending", accessor: (r) => formatCurrency(r.pendingSalary) },
      ],
      accountRows
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Employee Salary Accounts</h1>
          <p className="text-xs text-muted-foreground">
            Weekend weekly payroll driven by shift attendance, advance retakes/settlements, and auto-advance on overpayment.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-border bg-card p-1">
            <button
              type="button"
              onClick={() => setCycleMode("weekly")}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                cycleMode === "weekly" ? "bg-cobalt-600 text-white" : "text-muted-foreground"
              }`}
            >
              Weekend Weekly
            </button>
            <button
              type="button"
              onClick={() => setCycleMode("monthly")}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                cycleMode === "monthly" ? "bg-cobalt-600 text-white" : "text-muted-foreground"
              }`}
            >
              Monthly
            </button>
          </div>

          {cycleMode === "weekly" ? (
            <div className="flex items-center gap-1 rounded-xl border border-border bg-card p-1">
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                onClick={() =>
                  setWeekAnchor((w) => format(addDays(parseISO(w), -7), "yyyy-MM-dd"))
                }
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="px-2 text-xs font-semibold">{week.label}</span>
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                onClick={() =>
                  setWeekAnchor((w) => format(addDays(parseISO(w), 7), "yyyy-MM-dd"))
                }
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <Input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-40"
            />
          )}

          <Button variant="outline" size="sm" onClick={handleExportExcel}>
            <FileSpreadsheet className="h-4 w-4" />
            Excel
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportPdf}>
            <Download className="h-4 w-4" />
            PDF
          </Button>
          {canManage && (
            <>
              <Button variant="outline" size="sm" onClick={() => setAdvOpen(true)}>
                <HandCoins className="h-4 w-4" />
                Give Advance
              </Button>
              <Button variant="outline" size="sm" onClick={() => setDedOpen(true)}>
                Add Deduction
              </Button>
              <Button
                size="sm"
                className="bg-cobalt-600 text-white hover:bg-cobalt-500"
                onClick={() => {
                  setPayExpectedSalary(0);
                  payForm.reset({
                    employee_id: "",
                    salary_month:
                      cycleMode === "weekly" ? week.weekEnd.slice(0, 7) : selectedMonth,
                    amount: 0,
                    advance_deducted: 0,
                    additional_deductions: 0,
                    payment_date: todayStr,
                    payment_method: "cash",
                    reference_number: "",
                    remarks: "",
                  });
                  setPayOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Pay Salary
              </Button>
            </>
          )}
        </div>
      </div>

      <Tabs defaultValue={searchParams.get("tab") || "accounts"}>
        <TabsList>
          <TabsTrigger value="accounts">
            {cycleMode === "weekly" ? "Weekend Payroll Sheet" : "Monthly Salary Accounts"}
          </TabsTrigger>
          <TabsTrigger value="payments">Payment History ({payments.length})</TabsTrigger>
          <TabsTrigger value="advances">
            Advances & Settlements ({advances.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="accounts">
          <Card className="rounded-2xl">
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>
                  {cycleMode === "weekly"
                    ? `Weekend Salary Payout (${week.label})`
                    : `Monthly Salary Accounts (${selectedMonth})`}
                </CardTitle>
                <CardDescription>
                  Shifts sync automatically. Paying more than pending salary converts the extra amount into an Employee Advance.
                </CardDescription>
              </div>
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search employee..."
                className="sm:w-64"
              />
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <p className="py-8 text-center text-xs text-muted-foreground">Loading salary accounts...</p>
              ) : accountRows.length === 0 ? (
                <EmptyState
                  icon={Wallet}
                  title="No employee salary accounts"
                  description="Add employees first to manage their weekly payouts and advances."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Rate</TableHead>
                      <TableHead>Shifts</TableHead>
                      <TableHead>Accrued Salary</TableHead>
                      <TableHead>Open Advance</TableHead>
                      <TableHead>Paid</TableHead>
                      <TableHead>Pending</TableHead>
                      {canManage && <TableHead className="text-right">Actions</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {accountRows.map(
                      ({
                        employee,
                        openAdvance,
                        totalShifts,
                        accruedSalary,
                        periodDeductions,
                        cashPaidThisPeriod,
                        pendingSalary,
                      }) => (
                        <TableRow key={employee.id}>
                          <TableCell>
                            <p className="font-medium">{employee.full_name}</p>
                            <p className="text-xs text-muted-foreground">
                              {employee.employee_code} • {employee.designation}
                            </p>
                          </TableCell>
                          <TableCell className="text-xs">
                            <p className="font-medium">{formatCurrency(employee.salary_amount)}</p>
                            <p className="text-[11px] text-muted-foreground capitalize">
                              {employee.salary_type}
                            </p>
                          </TableCell>
                          <TableCell className="text-xs font-semibold">
                            {totalShifts > 0 ? `${totalShifts} shifts` : "—"}
                          </TableCell>
                          <TableCell className="text-xs font-semibold text-cobalt-600 dark:text-cobalt-400">
                            {formatCurrency(accruedSalary)}
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1.5">
                              <span
                                className={
                                  openAdvance > 0
                                    ? "text-xs font-semibold text-amber-600 dark:text-amber-400"
                                    : "text-xs text-muted-foreground"
                                }
                              >
                                {formatCurrency(openAdvance)}
                              </span>
                              {canManage && openAdvance > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSettleTarget({ employee, openAdvance });
                                    setSettleAmount(String(openAdvance));
                                  }}
                                  className="rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold hover:border-cobalt-600 hover:text-cobalt-600"
                                >
                                  Settle
                                </button>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                            {formatCurrency(cashPaidThisPeriod)}
                          </TableCell>
                          <TableCell
                            className={
                              pendingSalary > 0
                                ? "text-sm font-bold text-cobalt-600 dark:text-cobalt-400"
                                : "text-xs text-muted-foreground"
                            }
                          >
                            {formatCurrency(pendingSalary)}
                          </TableCell>
                          {canManage && (
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setRateEmployee(employee);
                                    setRateType(employee.salary_type);
                                    setRateAmount(String(employee.salary_amount));
                                  }}
                                  title="Configure Rate"
                                >
                                  <Settings2 className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  className="bg-cobalt-600 text-white hover:bg-cobalt-500"
                                  onClick={() => {
                                    setPayExpectedSalary(pendingSalary);
                                    payForm.reset({
                                      employee_id: employee.id,
                                      salary_month:
                                        cycleMode === "weekly"
                                          ? week.weekEnd.slice(0, 7)
                                          : selectedMonth,
                                      amount: pendingSalary > 0 ? pendingSalary : 0,
                                      advance_deducted: 0,
                                      additional_deductions: periodDeductions,
                                      payment_date: todayStr,
                                      payment_method: "cash",
                                      reference_number: "",
                                      remarks:
                                        cycleMode === "weekly"
                                          ? `Weekend payout (${week.label}) • ${totalShifts} shifts`
                                          : `Monthly payout (${selectedMonth})`,
                                    });
                                    setPayOpen(true);
                                  }}
                                >
                                  Pay
                                </Button>
                              </div>
                            </TableCell>
                          )}
                        </TableRow>
                      )
                    )}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="payments">
          <Card className="rounded-2xl">
            <CardHeader>
              <CardTitle>Salary Payment Audit Trail</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Employee</TableHead>
                    <TableHead>Period</TableHead>
                    <TableHead>Salary Settled</TableHead>
                    <TableHead>Advance Retaken</TableHead>
                    <TableHead>Extra → Advance</TableHead>
                    <TableHead>Cash Paid</TableHead>
                    <TableHead>Method</TableHead>
                    {canManage && <TableHead className="text-right">Action</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.map((p) => {
                    const emp = employees.find((e) => e.id === p.employee_id);
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="text-xs">{formatDate(p.payment_date)}</TableCell>
                        <TableCell className="text-xs font-medium">
                          {emp ? `${emp.employee_code} • ${emp.full_name}` : p.employee_id}
                        </TableCell>
                        <TableCell className="text-xs">
                          <Badge variant="outline" className="capitalize">
                            {p.pay_period_type || "monthly"}
                          </Badge>{" "}
                          {p.period_start && p.period_end
                            ? `${formatDate(p.period_start, "dd MMM")}–${formatDate(p.period_end, "dd MMM")}`
                            : p.salary_month}
                        </TableCell>
                        <TableCell className="text-xs">{formatCurrency(p.amount)}</TableCell>
                        <TableCell className="text-xs">{formatCurrency(p.advance_deducted)}</TableCell>
                        <TableCell className="text-xs">
                          {Number(p.overpaid_to_advance || 0) > 0 ? (
                            <Badge variant="info">
                              +{formatCurrency(p.overpaid_to_advance)} Advance
                            </Badge>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatCurrency(p.net_paid)}
                        </TableCell>
                        <TableCell className="text-xs uppercase">
                          {p.payment_method.replace("_", " ")}
                        </TableCell>
                        {canManage && (
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-destructive hover:text-destructive"
                              onClick={() =>
                                setDeleteAdvTarget({
                                  kind: "salary_payment",
                                  id: p.id,
                                  label: `${emp?.full_name || "Employee"} salary (${formatDate(p.payment_date)})`,
                                  amount: Number(p.net_paid),
                                })
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="advances">
          <div className="space-y-6">
            {/* Separate Labour Advance Spaces Directory */}
            <Card className="rounded-2xl">
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Labour Advance Spaces</CardTitle>
                  <CardDescription>
                    Select any worker to open their own Advance & Settlement workspace (Pay, Edit, Settle, Delete & Export).
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={advSearch}
                    onChange={(e) => setAdvSearch(e.target.value)}
                    placeholder="Search labour..."
                    className="h-8 w-44 text-xs"
                  />
                  {canManage && (
                    <Button size="sm" onClick={() => setAdvOpen(true)}>
                      <Plus className="h-4 w-4" />
                      Give Advance
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {employees
                    .filter((emp) => {
                      const q = advSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        emp.full_name.toLowerCase().includes(q) ||
                        emp.employee_code.toLowerCase().includes(q) ||
                        emp.designation.toLowerCase().includes(q)
                      );
                    })
                    .sort((a, b) => {
                      const remA = advances
                        .filter((x) => x.employee_id === a.id)
                        .reduce((s, x) => s + Number(x.remaining_amount || 0), 0);
                      const remB = advances
                        .filter((x) => x.employee_id === b.id)
                        .reduce((s, x) => s + Number(x.remaining_amount || 0), 0);
                      return remB - remA;
                    })
                    .map((emp) => {
                      const empAdv = advances.filter((a) => a.employee_id === emp.id);
                      const totalGiven = empAdv.reduce((s, a) => s + Number(a.amount || 0), 0);
                      const openRem = empAdv.reduce(
                        (s, a) => s + Number(a.remaining_amount || 0),
                        0
                      );
                      const settledAmt = Math.max(0, totalGiven - openRem);

                      return (
                        <div
                          key={emp.id}
                          onClick={() => navigate(`${basePath}/salaries/advances/${emp.id}`)}
                          className="group cursor-pointer rounded-xl border border-border bg-card p-3.5 transition-all hover:border-primary/60 hover:shadow-sm"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-sm group-hover:text-primary">
                                {emp.full_name}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {emp.employee_code} • {emp.designation}
                              </p>
                            </div>
                            {openRem > 0 ? (
                              <Badge variant="warning">Open</Badge>
                            ) : totalGiven > 0 ? (
                              <Badge variant="success">Settled</Badge>
                            ) : (
                              <Badge variant="outline">No Adv</Badge>
                            )}
                          </div>

                          <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-muted/40 p-2 text-[11px]">
                            <div>
                              <p className="text-[10px] text-muted-foreground">Paid</p>
                              <p className="font-semibold">{formatCurrency(totalGiven)}</p>
                            </div>
                            <div>
                              <p className="text-[10px] text-muted-foreground">Settled</p>
                              <p className="font-semibold text-emerald-500">
                                {formatCurrency(settledAmt)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] text-muted-foreground">Open</p>
                              <p
                                className={`font-bold ${
                                  openRem > 0 ? "text-amber-500" : "text-emerald-500"
                                }`}
                              >
                                {formatCurrency(openRem)}
                              </p>
                            </div>
                          </div>

                          <div className="mt-2.5 flex items-center justify-between text-[11px] font-medium text-primary">
                            <span className="inline-flex items-center gap-1">
                              Open Advance Space
                              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                            </span>
                            {canManage && empAdv.length > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeleteAdvTarget({
                                    kind: "clear_all",
                                    id: emp.id,
                                    label: `All advance history for ${emp.full_name}`,
                                    amount: totalGiven,
                                  });
                                }}
                                title="Delete all advance history for this employee"
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-destructive hover:bg-destructive/10"
                              >
                                <Trash2 className="h-3 w-3" />
                                Delete History
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-2xl">
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Employee Open Advance Balances</CardTitle>
                  <CardDescription>
                    Retake advances during weekend salary payout or settle directly in full anytime.
                  </CardDescription>
                </div>
                {canManage && (
                  <Button size="sm" onClick={() => setAdvOpen(true)}>
                    <Plus className="h-4 w-4" />
                    Give Advance
                  </Button>
                )}
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Total Advances Given</TableHead>
                      <TableHead>Open Remaining Balance</TableHead>
                      {canManage && <TableHead className="text-right">Manage Actions</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {employees.map((emp) => {
                      const empAdv = advances.filter((a) => a.employee_id === emp.id);
                      const totalGiven = empAdv.reduce((s, a) => s + Number(a.amount || 0), 0);
                      const openRem = empAdv.reduce(
                        (s, a) => s + Number(a.remaining_amount || 0),
                        0
                      );
                      if (totalGiven === 0 && openRem === 0) return null;
                      return (
                        <TableRow key={emp.id}>
                          <TableCell className="text-xs font-medium">
                            {emp.employee_code} • {emp.full_name}
                          </TableCell>
                          <TableCell className="text-xs">{formatCurrency(totalGiven)}</TableCell>
                          <TableCell className="text-sm font-bold text-amber-600 dark:text-amber-400">
                            {formatCurrency(openRem)}
                          </TableCell>
                          {canManage && (
                            <TableCell className="text-right">
                              <div className="inline-flex flex-wrap justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    advForm.reset({
                                      employee_id: emp.id,
                                      amount: 0,
                                      advance_date: todayStr,
                                      payment_method: "cash",
                                      reference_number: "",
                                      remarks: "",
                                    });
                                    setAdvOpen(true);
                                  }}
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  Pay Advance
                                </Button>
                                {openRem > 0 ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setSettleTarget({ employee: emp, openAdvance: openRem });
                                      setSettleAmount(String(openRem));
                                    }}
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                                    Settle Advance
                                  </Button>
                                ) : (
                                  <Badge variant="success">Fully Settled</Badge>
                                )}
                              </div>
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card className="rounded-2xl">
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Manage Labour Advances & Settlements</CardTitle>
                  <CardDescription>
                    Edit paid advance amounts, update remaining balance, settle, or delete entries.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex rounded-lg border border-border bg-muted/40 p-1">
                    {(
                      [
                        { id: "all", label: "All" },
                        { id: "open", label: "Open" },
                        { id: "settled", label: "Settled" },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setAdvStatusFilter(f.id)}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          advStatusFilter === f.id
                            ? "bg-primary text-primary-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <Input
                    value={advSearch}
                    onChange={(e) => setAdvSearch(e.target.value)}
                    placeholder="Filter by labour name..."
                    className="h-8 w-44 text-xs"
                  />
                </div>
              </CardHeader>
              <CardContent className="grid gap-6 lg:grid-cols-2">
                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Advances Paid to Labour ({advances.length})
                  </h4>
                  <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                    {advances
                      .filter((a) => {
                        const rem = Number(a.remaining_amount || 0);
                        if (advStatusFilter === "open" && rem <= 0) return false;
                        if (advStatusFilter === "settled" && rem > 0) return false;
                        const q = advSearch.trim().toLowerCase();
                        if (!q) return true;
                        const emp = employees.find((e) => e.id === a.employee_id);
                        return (
                          (emp?.full_name || "").toLowerCase().includes(q) ||
                          (a.remarks || "").toLowerCase().includes(q)
                        );
                      })
                      .map((a) => {
                        const emp = employees.find((e) => e.id === a.employee_id);
                        const rem = Number(a.remaining_amount || 0);
                        return (
                          <div key={a.id} className="rounded-xl border border-border p-3 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="font-semibold">
                                  {emp ? `${emp.employee_code} • ${emp.full_name}` : a.employee_id}
                                </p>
                                <p className="mt-0.5 text-muted-foreground">
                                  {formatDate(a.advance_date)} • {a.payment_method.toUpperCase()} •
                                  Remaining:{" "}
                                  <strong
                                    className={
                                      rem > 0
                                        ? "text-amber-600 dark:text-amber-400"
                                        : "text-emerald-500"
                                    }
                                  >
                                    {rem > 0 ? formatCurrency(rem) : "Settled"}
                                  </strong>
                                </p>
                              </div>
                              <span className="text-sm font-bold">{formatCurrency(a.amount)}</span>
                            </div>
                            {a.remarks && (
                              <p className="mt-1 text-muted-foreground">{a.remarks}</p>
                            )}
                            {canManage && (
                              <div className="mt-2 flex flex-wrap justify-end gap-1.5 border-t border-border/60 pt-2">
                                {rem > 0 && emp && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-[11px]"
                                    onClick={() => {
                                      setSettleTarget({ employee: emp, openAdvance: rem });
                                      setSettleAmount(String(rem));
                                    }}
                                  >
                                    <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                                    Settle
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 text-[11px]"
                                  onClick={() => {
                                    setEditAdvTarget(a);
                                    setEditAdvAmount(String(a.amount));
                                    setEditAdvRemaining(String(a.remaining_amount));
                                    setEditAdvDate(a.advance_date);
                                    setEditAdvMethod(a.payment_method);
                                    setEditAdvRef(a.reference_number || "");
                                    setEditAdvRemarks(a.remarks || "");
                                  }}
                                >
                                  <Pencil className="h-3 w-3" />
                                  Edit
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 text-[11px] text-destructive hover:text-destructive"
                                  onClick={() =>
                                    setDeleteAdvTarget({
                                      kind: "advance",
                                      id: a.id,
                                      label: `${emp?.full_name || "Labour"} (${formatDate(a.advance_date)})`,
                                      amount: Number(a.amount),
                                    })
                                  }
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>

                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Direct Advance Settlements ({repayments.length})
                  </h4>
                  <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                    {repayments.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No direct settlements recorded yet.</p>
                    ) : (
                      repayments
                        .filter((r) => {
                          const q = advSearch.trim().toLowerCase();
                          if (!q) return true;
                          const emp = employees.find((e) => e.id === r.employee_id);
                          return (
                            (emp?.full_name || "").toLowerCase().includes(q) ||
                            (r.remarks || "").toLowerCase().includes(q)
                          );
                        })
                        .map((r) => {
                          const emp = employees.find((e) => e.id === r.employee_id);
                          return (
                            <div key={r.id} className="rounded-xl border border-border p-3 text-xs">
                              <div className="flex justify-between font-semibold">
                                <span>{emp?.full_name || r.employee_id}</span>
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  -{formatCurrency(r.amount)}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center justify-between gap-2 text-muted-foreground">
                                <span>
                                  {formatDate(r.repayment_date)} • {r.payment_method.toUpperCase()}
                                  {r.remarks ? ` • ${r.remarks}` : ""}
                                </span>
                                {canManage && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 px-2 text-[11px] text-destructive hover:text-destructive"
                                    onClick={() =>
                                      setDeleteAdvTarget({
                                        kind: "repayment",
                                        id: r.id,
                                        label: `${emp?.full_name || "Labour"} settlement (${formatDate(r.repayment_date)})`,
                                        amount: Number(r.amount),
                                      })
                                    }
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* Pay Salary Modal */}
      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Record {cycleMode === "weekly" ? "Weekend" : "Monthly"} Salary Payment
            </DialogTitle>
            <DialogDescription>
              Retake advance if needed, or pay extra — any overpayment above salary automatically creates an Employee Advance.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={payForm.handleSubmit((v) => payMutation.mutate(v))} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Employee</Label>
              <Select
                value={watchPayEmpId}
                onValueChange={(v) => {
                  payForm.setValue("employee_id", v);
                  const row = accountRows.find((r) => r.employee.id === v);
                  if (row) {
                    setPayExpectedSalary(row.pendingSalary);
                    payForm.setValue("amount", row.pendingSalary > 0 ? row.pendingSalary : 0);
                    payForm.setValue("advance_deducted", 0);
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent>
                  {accountRows.map((r) => (
                    <SelectItem key={r.employee.id} value={r.employee.id}>
                      {r.employee.employee_code} • {r.employee.full_name} (Pending:{" "}
                      {formatCurrency(r.pendingSalary)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {watchPayEmpId && (
              <div className="rounded-xl border border-border bg-muted/40 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span>Period Salary Due:</span>
                  <strong>{formatCurrency(payExpectedSalary)}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Employee Open Advance:</span>
                  <strong className="text-amber-600 dark:text-amber-400">
                    {formatCurrency(selectedEmpOpenAdvance)}
                  </strong>
                </div>
                {selectedEmpOpenAdvance > 0 && (
                  <div className="flex gap-2 pt-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      onClick={() => {
                        payForm.setValue("advance_deducted", 0);
                        payForm.setValue("amount", payExpectedSalary);
                      }}
                    >
                      Keep Advance (Deduct ₹0)
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      onClick={() => {
                        const ded = Math.min(selectedEmpOpenAdvance, payExpectedSalary);
                        payForm.setValue("advance_deducted", ded);
                        payForm.setValue("amount", Math.max(0, payExpectedSalary - ded));
                      }}
                    >
                      Retake Max / Settle Advance
                    </Button>
                  </div>
                )}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Payment Date</Label>
                <Input type="date" {...payForm.register("payment_date")} />
              </div>
              <div className="space-y-1.5">
                <Label>Expected Salary Due (INR)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={payExpectedSalary}
                  onChange={(e) => setPayExpectedSalary(Number(e.target.value) || 0)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Cash / Bank Amount Paid (INR)</Label>
                <Input type="number" step="0.01" {...payForm.register("amount")} />
              </div>
              <div className="space-y-1.5">
                <Label>Advance Retaken (INR)</Label>
                <Input type="number" step="0.01" {...payForm.register("advance_deducted")} />
              </div>
              <div className="space-y-1.5">
                <Label>Additional Deductions (INR)</Label>
                <Input type="number" step="0.01" {...payForm.register("additional_deductions")} />
              </div>
              <div className="space-y-1.5">
                <Label>Payment Method</Label>
                <Select
                  value={payForm.watch("payment_method")}
                  onValueChange={(v) => payForm.setValue("payment_method", v as PaymentMethod)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                    <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                    <SelectItem value="cheque">Cheque</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {overpaymentPreview.overpaidToAdvance > 0 && (
              <div className="rounded-xl border border-cobalt-600/30 bg-cobalt-600/10 p-3 text-xs text-foreground">
                Extra{" "}
                <strong className="text-cobalt-600 dark:text-cobalt-400">
                  {formatCurrency(overpaymentPreview.overpaidToAdvance)}
                </strong>{" "}
                paid above salary due will automatically be recorded as an{" "}
                <strong>Employee Advance</strong>.
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Reference Number</Label>
              <Input {...payForm.register("reference_number")} />
            </div>
            <div className="space-y-1.5">
              <Label>Remarks</Label>
              <Textarea {...payForm.register("remarks")} />
            </div>
            <div className="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
              Recording this payout automatically updates <strong className="text-foreground">Company Accounts → Expenses</strong> with the employee name, paid amount, mode, and date.
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPayOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={payMutation.isPending}>
                {payMutation.isPending ? "Recording..." : "Record Payment"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Give Advance Modal */}
      <Dialog open={advOpen} onOpenChange={setAdvOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Give Employee Advance</DialogTitle>
            <DialogDescription>
              Can be retaken from future weekend salary payouts or settled directly in full.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={advForm.handleSubmit((v) => advMutation.mutate(v))} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Employee</Label>
              <Select
                value={advForm.watch("employee_id")}
                onValueChange={(v) => advForm.setValue("employee_id", v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent>
                  {employees.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.employee_code} • {e.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Advance Amount (INR)</Label>
                <Input type="number" step="0.01" {...advForm.register("amount")} />
              </div>
              <div className="space-y-1.5">
                <Label>Advance Date</Label>
                <Input type="date" {...advForm.register("advance_date")} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Payment Method</Label>
              <Select
                value={advForm.watch("payment_method")}
                onValueChange={(v) => advForm.setValue("payment_method", v as PaymentMethod)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                  <SelectItem value="upi">UPI</SelectItem>
                  <SelectItem value="cheque">Cheque</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Remarks</Label>
              <Textarea {...advForm.register("remarks")} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAdvOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={advMutation.isPending}>
                Save Advance
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Settle Advance Directly Modal */}
      <Dialog open={Boolean(settleTarget)} onOpenChange={(o) => !o && setSettleTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Settle Advance • {settleTarget?.employee.full_name}</DialogTitle>
            <DialogDescription>
              Open Advance Balance: {formatCurrency(settleTarget?.openAdvance)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <Label>Settlement Amount (INR)</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => setSettleAmount(String(settleTarget?.openAdvance || 0))}
              >
                Settle Full Balance
              </Button>
            </div>
            <Input
              type="number"
              step="0.01"
              value={settleAmount}
              onChange={(e) => setSettleAmount(e.target.value)}
            />
            <div className="space-y-1.5">
              <Label>Method</Label>
              <Select
                value={settleMethod}
                onValueChange={(v) => setSettleMethod(v as PaymentMethod)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="upi">UPI</SelectItem>
                  <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                  <SelectItem value="cheque">Cheque</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Reference Number</Label>
              <Input value={settleRef} onChange={(e) => setSettleRef(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Remarks</Label>
              <Input value={settleRemarks} onChange={(e) => setSettleRemarks(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSettleTarget(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => settleMutation.mutate()}
              disabled={!settleAmount || Number(settleAmount) <= 0 || settleMutation.isPending}
            >
              {settleMutation.isPending ? "Settling..." : "Confirm Settlement"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Additional Deduction Modal */}
      <Dialog open={dedOpen} onOpenChange={setDedOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record Salary Deduction</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Employee</Label>
              <Select value={dedEmpId} onValueChange={setDedEmpId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent>
                  {employees.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.employee_code} • {e.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Deduction Amount (INR)</Label>
              <Input
                type="number"
                step="0.01"
                value={dedAmount}
                onChange={(e) => setDedAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Reason</Label>
              <Input value={dedReason} onChange={(e) => setDedReason(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDedOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => dedMutation.mutate()}
              disabled={!dedEmpId || !dedAmount || !dedReason || dedMutation.isPending}
            >
              Save Deduction
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Configure Individual Rate */}
      <Dialog open={Boolean(rateEmployee)} onOpenChange={(o) => !o && setRateEmployee(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Salary Settings • {rateEmployee?.full_name}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveRate} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Salary Type</Label>
              <Select value={rateType} onValueChange={(v) => setRateType(v as "daily" | "monthly")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Daily Wage (Shift Multiplier)</SelectItem>
                  <SelectItem value="monthly">Monthly Salary</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Base Rate (INR)</Label>
              <Input
                type="number"
                step="0.01"
                value={rateAmount}
                onChange={(e) => setRateAmount(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRateEmployee(null)}>
                Cancel
              </Button>
              <Button type="submit">Update Rate</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Manage / Edit Advance Paid to Labour */}
      <Dialog open={Boolean(editAdvTarget)} onOpenChange={(o) => !o && setEditAdvTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Manage Labour Advance Payment</DialogTitle>
            <DialogDescription>
              Edit advance amount paid, open remaining balance, date, method, or remarks.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Total Advance Paid (₹)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={editAdvAmount}
                  onChange={(e) => {
                    const nextAmt = Number(e.target.value) || 0;
                    setEditAdvAmount(e.target.value);
                    if (editAdvTarget) {
                      const settled = Math.max(
                        0,
                        Number(editAdvTarget.amount) - Number(editAdvTarget.remaining_amount)
                      );
                      setEditAdvRemaining(String(Math.max(0, nextAmt - settled)));
                    }
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Open Remaining Balance (₹)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={editAdvRemaining}
                  onChange={(e) => setEditAdvRemaining(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Advance Date</Label>
                <Input
                  type="date"
                  value={editAdvDate}
                  onChange={(e) => setEditAdvDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Payment Method</Label>
                <Select
                  value={editAdvMethod}
                  onValueChange={(v) => setEditAdvMethod(v as PaymentMethod)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                    <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                    <SelectItem value="cheque">Cheque</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Reference Number</Label>
              <Input value={editAdvRef} onChange={(e) => setEditAdvRef(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Remarks</Label>
              <Textarea
                rows={2}
                value={editAdvRemarks}
                onChange={(e) => setEditAdvRemarks(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditAdvTarget(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => updateAdvMutation.mutate()}
              disabled={updateAdvMutation.isPending}
            >
              {updateAdvMutation.isPending ? "Saving..." : "Save Advance Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm Delete Advance / Settlement */}
      <Dialog
        open={Boolean(deleteAdvTarget)}
        onOpenChange={(o) => !o && setDeleteAdvTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {deleteAdvTarget?.kind === "clear_all"
                ? "Delete Employee Advance History"
                : deleteAdvTarget?.kind === "advance"
                ? "Delete Labour Advance"
                : deleteAdvTarget?.kind === "salary_payment"
                ? "Delete Salary Payment History"
                : "Delete Settlement"}
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to delete {deleteAdvTarget?.label} (
              {formatCurrency(deleteAdvTarget?.amount || 0)})? Open balances and linked Accounts entries will be restored automatically.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteAdvTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteAdvOrRepaymentMutation.isPending}
              onClick={() => deleteAdvOrRepaymentMutation.mutate()}
            >
              {deleteAdvOrRepaymentMutation.isPending ? "Deleting..." : "Confirm Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
