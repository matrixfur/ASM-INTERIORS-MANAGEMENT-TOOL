import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Download,
  FileSpreadsheet,
  HandCoins,
  Plus,
  Settings2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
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
import { summarizeEmployeeMonthAttendance } from "@/lib/attendanceUtils";
import { salaryAdvanceSchema, salaryPaymentSchema } from "@/lib/validations";
import { formatCurrency, formatDate } from "@/lib/utils";
import { exportToExcel, exportToPdf } from "@/services/exportService";
import {
  listSalaryAccountsOverview,
  recordSalaryAdvance,
  recordSalaryDeduction,
  recordSalaryPayment,
  upsertEmployeeSalarySettings,
} from "@/services/salaryService";
import { useAuthStore } from "@/stores/authStore";
import type { Employee } from "@/types/database";
import type { z } from "zod";

type PaymentForm = z.infer<typeof salaryPaymentSchema>;
type AdvanceForm = z.infer<typeof salaryAdvanceSchema>;

export function SalariesPage() {
  const queryClient = useQueryClient();
  const { profile, hasPermission } = useAuthStore();
  const canManage = profile?.role === "owner" || hasPermission("can_manage_salaries");

  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), "yyyy-MM"));
  const [search, setSearch] = useState("");
  const [payOpen, setPayOpen] = useState(false);
  const [advOpen, setAdvOpen] = useState(false);
  const [dedOpen, setDedOpen] = useState(false);
  const [rateEmployee, setRateEmployee] = useState<Employee | null>(null);
  const [rateType, setRateType] = useState<"daily" | "monthly">("monthly");
  const [rateAmount, setRateAmount] = useState("0");
  const [dedEmpId, setDedEmpId] = useState("");
  const [dedAmount, setDedAmount] = useState("");
  const [dedReason, setDedReason] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["salary-overview"],
    queryFn: listSalaryAccountsOverview,
  });

  const employees = (data?.employees ?? []) as Employee[];
  const payments = data?.payments ?? [];
  const advances = data?.advances ?? [];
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
        const paidThisMonth = payments
          .filter((p) => p.employee_id === emp.id && p.salary_month === selectedMonth)
          .reduce((sum, p) => sum + Number(p.net_paid || 0), 0);

        const openAdvance = advances
          .filter((a) => a.employee_id === emp.id)
          .reduce((sum, a) => sum + Number(a.remaining_amount || 0), 0);

        const monthDeductions = deductions
          .filter((d) => d.employee_id === emp.id && d.salary_month === selectedMonth)
          .reduce((sum, d) => sum + Number(d.amount || 0), 0);

        const shiftSummary = summarizeEmployeeMonthAttendance(
          attendance,
          emp.id,
          selectedMonth
        );

        const accruedSalary =
          emp.salary_type === "daily"
            ? shiftSummary.totalEarned
            : Number(emp.salary_amount);

        const pendingSalary = Math.max(0, accruedSalary - paidThisMonth - monthDeductions);

        return {
          employee: emp,
          paidThisMonth,
          openAdvance,
          monthDeductions,
          totalShifts: shiftSummary.totalShifts,
          shiftEarned: shiftSummary.totalEarned,
          pendingSalary,
        };
      });
  }, [employees, payments, advances, deductions, attendance, selectedMonth, search]);

  const payForm = useForm<PaymentForm>({
    resolver: zodResolver(salaryPaymentSchema),
    defaultValues: {
      employee_id: "",
      salary_month: selectedMonth,
      amount: 0,
      advance_deducted: 0,
      additional_deductions: 0,
      payment_date: format(new Date(), "yyyy-MM-dd"),
      payment_method: "bank_transfer",
      reference_number: "",
      remarks: "",
    },
  });

  const advForm = useForm<AdvanceForm>({
    resolver: zodResolver(salaryAdvanceSchema),
    defaultValues: {
      employee_id: "",
      amount: 0,
      advance_date: format(new Date(), "yyyy-MM-dd"),
      payment_method: "cash",
      reference_number: "",
      remarks: "",
    },
  });

  const payMutation = useMutation({
    mutationFn: recordSalaryPayment,
    onSuccess: () => {
      toast.success("Salary payment recorded and audit trail updated.");
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
      payForm.reset();
      setPayOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Payment failed"),
  });

  const advMutation = useMutation({
    mutationFn: (vals: AdvanceForm) => recordSalaryAdvance(vals, profile!.id),
    onSuccess: () => {
      toast.success("Salary advance recorded.");
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
      advForm.reset();
      setAdvOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Advance failed"),
  });

  const dedMutation = useMutation({
    mutationFn: () =>
      recordSalaryDeduction(
        {
          employee_id: dedEmpId,
          salary_month: selectedMonth,
          amount: Number(dedAmount),
          reason: dedReason,
          deduction_date: format(new Date(), "yyyy-MM-dd"),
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
          effective_from: format(new Date(), "yyyy-MM-dd"),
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

  const handleExportExcel = () => {
    exportToExcel(
      `Salary_${selectedMonth}`,
      `Salary_Statement_${selectedMonth}`,
      [
        { header: "Employee ID", accessor: (r) => r.employee.employee_code },
        { header: "Name", accessor: (r) => r.employee.full_name },
        { header: "Designation", accessor: (r) => r.employee.designation },
        { header: "Salary Type", accessor: (r) => r.employee.salary_type },
        { header: "Base Rate (INR)", accessor: (r) => Number(r.employee.salary_amount) },
        { header: "Shifts Worked", accessor: (r) => r.totalShifts },
        { header: "Shift Earned (INR)", accessor: (r) => r.shiftEarned },
        { header: "Open Advance (INR)", accessor: (r) => r.openAdvance },
        { header: "Deductions (INR)", accessor: (r) => r.monthDeductions },
        { header: "Net Paid (INR)", accessor: (r) => r.paidThisMonth },
        { header: "Pending (INR)", accessor: (r) => r.pendingSalary },
      ],
      accountRows
    );
  };

  const handleExportPdf = () => {
    exportToPdf(
      `Monthly Salary Statement (${selectedMonth})`,
      "Individual employee salary accounts, advances, deductions, and net payouts",
      `Salary_Statement_${selectedMonth}`,
      [
        { header: "Emp ID", accessor: (r) => r.employee.employee_code },
        { header: "Employee", accessor: (r) => r.employee.full_name },
        { header: "Type", accessor: (r) => r.employee.salary_type },
        { header: "Base Rate", accessor: (r) => formatCurrency(r.employee.salary_amount) },
        { header: "Shifts", accessor: (r) => r.totalShifts },
        { header: "Shift Earned", accessor: (r) => formatCurrency(r.shiftEarned) },
        { header: "Open Advance", accessor: (r) => formatCurrency(r.openAdvance) },
        { header: "Net Paid", accessor: (r) => formatCurrency(r.paidThisMonth) },
        { header: "Pending", accessor: (r) => formatCurrency(r.pendingSalary) },
      ],
      accountRows
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Employee Salary Accounts</h1>
          <p className="text-xs text-muted-foreground">
            Individual salary settings, advances, deductions, duplicate-payment protection, and statements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="w-40"
          />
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
                Record Advance
              </Button>
              <Button variant="outline" size="sm" onClick={() => setDedOpen(true)}>
                Add Deduction
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  payForm.setValue("salary_month", selectedMonth);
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

      <Tabs defaultValue="accounts">
        <TabsList>
          <TabsTrigger value="accounts">Individual Salary Accounts</TabsTrigger>
          <TabsTrigger value="payments">Payment History ({payments.length})</TabsTrigger>
          <TabsTrigger value="advances">Advances ({advances.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="accounts">
          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Salary Accounts ({selectedMonth})</CardTitle>
                <CardDescription>Each employee maintains an independent salary ledger.</CardDescription>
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
                  description="Add employees first to manage their individual salary accounts."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Basis</TableHead>
                      <TableHead>Base Rate</TableHead>
                      <TableHead>Shifts ({selectedMonth})</TableHead>
                      <TableHead>Shift Earned</TableHead>
                      <TableHead>Open Advance</TableHead>
                      <TableHead>Month Deductions</TableHead>
                      <TableHead>Paid ({selectedMonth})</TableHead>
                      <TableHead>Pending</TableHead>
                      {canManage && <TableHead className="text-right">Manage</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {accountRows.map(
                      ({
                        employee,
                        paidThisMonth,
                        openAdvance,
                        monthDeductions,
                        totalShifts,
                        shiftEarned,
                        pendingSalary,
                      }) => (
                        <TableRow key={employee.id}>
                          <TableCell>
                            <p className="font-medium">{employee.full_name}</p>
                            <p className="text-xs text-muted-foreground">
                              {employee.employee_code} • {employee.designation}
                            </p>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="capitalize">
                              {employee.salary_type}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-medium">
                            {formatCurrency(employee.salary_amount)}
                          </TableCell>
                          <TableCell className="text-xs font-semibold">
                            {totalShifts > 0 ? `${totalShifts} shifts` : "—"}
                          </TableCell>
                          <TableCell className="text-xs font-medium text-cobalt-600 dark:text-cobalt-400">
                            {formatCurrency(shiftEarned)}
                          </TableCell>
                          <TableCell className={openAdvance > 0 ? "text-amber-500 font-medium" : ""}>
                            {formatCurrency(openAdvance)}
                          </TableCell>
                          <TableCell>{formatCurrency(monthDeductions)}</TableCell>
                          <TableCell className="text-emerald-500 font-medium">
                            {formatCurrency(paidThisMonth)}
                          </TableCell>
                          <TableCell className={pendingSalary > 0 ? "text-primary font-semibold" : ""}>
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
                                  onClick={() => {
                                    const defaultGross =
                                      employee.salary_type === "daily" && shiftEarned > 0
                                        ? Math.max(0, shiftEarned - paidThisMonth)
                                        : Number(employee.salary_amount);
                                    payForm.reset({
                                      employee_id: employee.id,
                                      salary_month: selectedMonth,
                                      amount: defaultGross,
                                      advance_deducted: Math.min(openAdvance, defaultGross),
                                      additional_deductions: monthDeductions,
                                      payment_date: format(new Date(), "yyyy-MM-dd"),
                                      payment_method: "bank_transfer",
                                      reference_number: "",
                                      remarks:
                                        employee.salary_type === "daily" && totalShifts > 0
                                          ? `Shift attendance (${totalShifts} shifts in ${selectedMonth})`
                                          : "",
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
          <Card>
            <CardHeader>
              <CardTitle>Salary Payment Audit Trail</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Employee</TableHead>
                    <TableHead>Month</TableHead>
                    <TableHead>Gross</TableHead>
                    <TableHead>Advance Deducted</TableHead>
                    <TableHead>Other Deductions</TableHead>
                    <TableHead>Net Paid</TableHead>
                    <TableHead>Method / Ref</TableHead>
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
                        <TableCell className="text-xs">{p.salary_month}</TableCell>
                        <TableCell className="text-xs">{formatCurrency(p.amount)}</TableCell>
                        <TableCell className="text-xs">{formatCurrency(p.advance_deducted)}</TableCell>
                        <TableCell className="text-xs">{formatCurrency(p.additional_deductions)}</TableCell>
                        <TableCell className="text-xs font-semibold text-emerald-500">
                          {formatCurrency(p.net_paid)}
                        </TableCell>
                        <TableCell className="text-xs uppercase">
                          {p.payment_method.replace("_", " ")} {p.reference_number ? `• ${p.reference_number}` : ""}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="advances">
          <Card>
            <CardHeader>
              <CardTitle>Salary Advances Ledger</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Employee</TableHead>
                    <TableHead>Advance Amount</TableHead>
                    <TableHead>Remaining Balance</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Remarks</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {advances.map((a) => {
                    const emp = employees.find((e) => e.id === a.employee_id);
                    return (
                      <TableRow key={a.id}>
                        <TableCell className="text-xs">{formatDate(a.advance_date)}</TableCell>
                        <TableCell className="text-xs font-medium">
                          {emp ? `${emp.employee_code} • ${emp.full_name}` : a.employee_id}
                        </TableCell>
                        <TableCell className="text-xs">{formatCurrency(a.amount)}</TableCell>
                        <TableCell className="text-xs font-semibold text-amber-500">
                          {formatCurrency(a.remaining_amount)}
                        </TableCell>
                        <TableCell className="text-xs uppercase">
                          {a.payment_method.replace("_", " ")}
                        </TableCell>
                        <TableCell className="text-xs">{a.remarks || "—"}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Pay Salary Modal */}
      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Salary Payment</DialogTitle>
            <DialogDescription>
              Duplicate monthly salary payments are blocked at the database level.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={payForm.handleSubmit((v) => payMutation.mutate(v))} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Employee</Label>
              <Select
                value={payForm.watch("employee_id")}
                onValueChange={(v) => {
                  payForm.setValue("employee_id", v);
                  const emp = employees.find((e) => e.id === v);
                  if (emp) payForm.setValue("amount", Number(emp.salary_amount));
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent>
                  {employees.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.employee_code} • {e.full_name} ({formatCurrency(e.salary_amount)}/{e.salary_type})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Salary Month</Label>
                <Input type="month" {...payForm.register("salary_month")} />
              </div>
              <div className="space-y-1.5">
                <Label>Payment Date</Label>
                <Input type="date" {...payForm.register("payment_date")} />
              </div>
              <div className="space-y-1.5">
                <Label>Gross Amount (INR)</Label>
                <Input type="number" step="0.01" {...payForm.register("amount")} />
              </div>
              <div className="space-y-1.5">
                <Label>Advance Deduction (INR)</Label>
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
                  onValueChange={(v) => payForm.setValue("payment_method", v as any)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                    <SelectItem value="cheque">Cheque</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Reference Number</Label>
              <Input {...payForm.register("reference_number")} />
            </div>
            <div className="space-y-1.5">
              <Label>Remarks</Label>
              <Textarea {...payForm.register("remarks")} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPayOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={payMutation.isPending}>
                {payMutation.isPending ? "Recording..." : "Record Salary Payment"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Advance Modal */}
      <Dialog open={advOpen} onOpenChange={setAdvOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Salary Advance</DialogTitle>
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
                <Label>Amount (INR)</Label>
                <Input type="number" step="0.01" {...advForm.register("amount")} />
              </div>
              <div className="space-y-1.5">
                <Label>Advance Date</Label>
                <Input type="date" {...advForm.register("advance_date")} />
              </div>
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

      {/* Additional Deduction Modal */}
      <Dialog open={dedOpen} onOpenChange={setDedOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record Salary Deduction ({selectedMonth})</DialogTitle>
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
              <Select value={rateType} onValueChange={(v) => setRateType(v as any)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="monthly">Monthly Salary</SelectItem>
                  <SelectItem value="daily">Daily Wage</SelectItem>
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
    </div>
  );
}
