import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { format } from "date-fns";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  HandCoins,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  User,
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
import { Textarea } from "@/components/ui/textarea";
import { formatCurrency, formatDate } from "@/lib/utils";
import { exportToExcel, exportToPdf } from "@/services/exportService";
import {
  clearEmployeeAdvanceHistory,
  deleteSalaryAdvance,
  deleteSalaryAdvanceRepayment,
  deleteSalaryPayment,
  listSalaryAccountsOverview,
  recordSalaryAdvance,
  settleEmployeeAdvance,
  updateSalaryAdvance,
} from "@/services/salaryService";
import { useAuthStore } from "@/stores/authStore";
import type { Employee, PaymentMethod, SalaryAdvance } from "@/types/database";

const giveAdvanceSchema = z.object({
  amount: z.coerce.number().positive("Advance amount must be greater than 0"),
  advance_date: z.string().min(1, "Advance date is required"),
  payment_method: z.enum(["cash", "upi", "bank_transfer", "cheque", "other"]),
  reference_number: z.string().optional(),
  remarks: z.string().optional(),
});

type GiveAdvanceForm = z.infer<typeof giveAdvanceSchema>;

type AdvanceLedgerItem =
  | {
      kind: "advance";
      id: string;
      date: string;
      amount: number;
      remaining: number;
      method: string;
      details: string;
      created_at: string;
      raw: SalaryAdvance;
    }
  | {
      kind: "settlement";
      id: string;
      date: string;
      amount: number;
      method: string;
      details: string;
      created_at: string;
    }
  | {
      kind: "salary_deduction";
      id: string;
      date: string;
      amount: number;
      method: string;
      details: string;
      created_at: string;
    };

export function LabourAdvanceDetailPage() {
  const { employeeId } = useParams<{ employeeId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile, hasPermission } = useAuthStore();
  const isOwner = profile?.role === "owner";
  const canManage = isOwner || hasPermission("can_manage_salaries");
  const basePath = isOwner ? "/owner" : "/manager";

  const todayStr = format(new Date(), "yyyy-MM-dd");

  const [filter, setFilter] = useState<"all" | "advance" | "settlements">("all");
  const [search, setSearch] = useState("");

  const [payAdvOpen, setPayAdvOpen] = useState(false);
  const [settleOpen, setSettleOpen] = useState(false);
  const [settleAmount, setSettleAmount] = useState("");
  const [settleDate, setSettleDate] = useState(todayStr);
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>("cash");
  const [settleRef, setSettleRef] = useState("");
  const [settleRemarks, setSettleRemarks] = useState("");

  const [editAdv, setEditAdv] = useState<SalaryAdvance | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editRemaining, setEditRemaining] = useState("");
  const [editDate, setEditDate] = useState(todayStr);
  const [editMethod, setEditMethod] = useState<PaymentMethod>("cash");
  const [editRef, setEditRef] = useState("");
  const [editRemarks, setEditRemarks] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<{
    kind: "advance" | "settlement" | "salary_deduction" | "clear_all";
    id: string;
    amount: number;
    details: string;
  } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["salary-overview"],
    queryFn: listSalaryAccountsOverview,
  });

  const employees = (data?.employees ?? []) as Employee[];
  const employee = employees.find((e) => e.id === employeeId) || null;
  const empAdvances = (data?.advances ?? []).filter((a) => a.employee_id === employeeId);
  const empRepayments = (data?.repayments ?? []).filter((r) => r.employee_id === employeeId);
  const empPayments = (data?.payments ?? []).filter(
    (p) => p.employee_id === employeeId && Number(p.advance_deducted || 0) > 0
  );

  const totalAdvancesPaid = empAdvances.reduce((s, a) => s + Number(a.amount || 0), 0);
  const openBalance = empAdvances.reduce((s, a) => s + Number(a.remaining_amount || 0), 0);
  const directlySettled = empRepayments.reduce((s, r) => s + Number(r.amount || 0), 0);
  const retakenInSalary = empPayments.reduce((s, p) => s + Number(p.advance_deducted || 0), 0);

  const advForm = useForm<GiveAdvanceForm>({
    resolver: zodResolver(giveAdvanceSchema),
    defaultValues: {
      amount: 0,
      advance_date: todayStr,
      payment_method: "cash",
      reference_number: "",
      remarks: "",
    },
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
    queryClient.invalidateQueries({ queryKey: ["account-transactions"] });
    queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
    queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
  };

  const giveAdvMutation = useMutation({
    mutationFn: (vals: GiveAdvanceForm) =>
      recordSalaryAdvance(
        {
          employee_id: employee!.id,
          amount: vals.amount,
          advance_date: vals.advance_date,
          payment_method: vals.payment_method,
          reference_number: vals.reference_number,
          remarks: vals.remarks,
        },
        profile!.id
      ),
    onSuccess: () => {
      toast.success("Advance paid to labour and updated in Accounts → Expenses.");
      invalidateAll();
      advForm.reset({
        amount: 0,
        advance_date: todayStr,
        payment_method: "cash",
        reference_number: "",
        remarks: "",
      });
      setPayAdvOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to pay advance"),
  });

  const settleMutation = useMutation({
    mutationFn: () =>
      settleEmployeeAdvance({
        employee_id: employee!.id,
        amount: Number(settleAmount),
        repayment_date: settleDate,
        payment_method: settleMethod,
        reference_number: settleRef || undefined,
        remarks: settleRemarks || undefined,
      }),
    onSuccess: () => {
      toast.success("Advance settlement recorded.");
      invalidateAll();
      setSettleOpen(false);
      setSettleAmount("");
      setSettleRef("");
      setSettleRemarks("");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Settlement failed"),
  });

  const updateAdvMutation = useMutation({
    mutationFn: () =>
      updateSalaryAdvance({
        advance_id: editAdv!.id,
        amount: Number(editAmount),
        remaining_amount: Number(editRemaining),
        advance_date: editDate,
        payment_method: editMethod,
        reference_number: editRef || undefined,
        remarks: editRemarks || undefined,
      }),
    onSuccess: () => {
      toast.success("Labour advance payment updated.");
      invalidateAll();
      setEditAdv(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Update failed"),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!deleteTarget) return;
      if (deleteTarget.kind === "advance") {
        await deleteSalaryAdvance(deleteTarget.id);
      } else if (deleteTarget.kind === "settlement") {
        await deleteSalaryAdvanceRepayment(deleteTarget.id);
      } else if (deleteTarget.kind === "salary_deduction") {
        await deleteSalaryPayment(deleteTarget.id);
      } else if (deleteTarget.kind === "clear_all" && employee) {
        await clearEmployeeAdvanceHistory(employee.id);
      }
    },
    onSuccess: () => {
      toast.success(
        deleteTarget?.kind === "clear_all"
          ? "Employee advance history cleared."
          : deleteTarget?.kind === "advance"
          ? "Advance deleted and balances restored."
          : deleteTarget?.kind === "salary_deduction"
          ? "Salary payout & advance deduction removed cleanly."
          : "Settlement deleted and advance balance restored."
      );
      invalidateAll();
      setDeleteTarget(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Delete failed"),
  });

  const ledgerItems: AdvanceLedgerItem[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    const advRows: AdvanceLedgerItem[] = empAdvances.map((a) => ({
      kind: "advance",
      id: a.id,
      date: a.advance_date,
      amount: Number(a.amount),
      remaining: Number(a.remaining_amount),
      method: a.payment_method,
      details: a.remarks || "Advance Paid to Labour",
      created_at: a.created_at,
      raw: a,
    }));

    const repRows: AdvanceLedgerItem[] = empRepayments.map((r) => ({
      kind: "settlement",
      id: r.id,
      date: r.repayment_date,
      amount: Number(r.amount),
      method: r.payment_method,
      details: r.remarks || "Direct Advance Settlement",
      created_at: r.created_at,
    }));

    const dedRows: AdvanceLedgerItem[] = empPayments.map((p) => ({
      kind: "salary_deduction",
      id: p.id,
      date: p.payment_date,
      amount: Number(p.advance_deducted),
      method: p.payment_method,
      details: `Retaken from Salary Payout (${p.pay_period_type || "weekly"})`,
      created_at: p.created_at,
    }));

    return [...advRows, ...repRows, ...dedRows]
      .filter((item) => {
        if (filter === "advance" && item.kind !== "advance") return false;
        if (filter === "settlements" && item.kind === "advance") return false;
        if (!q) return true;
        return (
          item.details.toLowerCase().includes(q) ||
          item.date.includes(q) ||
          item.method.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        return a.created_at < b.created_at ? 1 : -1;
      });
  }, [empAdvances, empRepayments, empPayments, filter, search]);

  if (isLoading) {
    return (
      <div className="py-16 text-center text-sm text-muted-foreground">
        Loading labour advance workspace...
      </div>
    );
  }

  if (!employee) {
    return (
      <div className="space-y-4">
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate(`${basePath}/salaries?tab=advances`)}
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Advances
        </Button>
        <EmptyState
          icon={HandCoins}
          title="Labour record not found"
          description="This employee may have been deleted or the URL is invalid."
          action={
            <Button onClick={() => navigate(`${basePath}/salaries?tab=advances`)}>
              Go to Advances & Settlements
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header + Back + Switcher */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`${basePath}/salaries?tab=advances`)}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Labour Advances
            </Button>

            {employees.length > 1 && (
              <select
                value={employee.id}
                onChange={(e) => navigate(`${basePath}/salaries/advances/${e.target.value}`)}
                className="h-8 rounded-md border border-input bg-background px-2.5 text-xs font-medium"
                aria-label="Switch Worker"
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    Switch: {emp.full_name} ({emp.employee_code})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <h1 className="font-display text-2xl font-bold">{employee.full_name} — Advances</h1>
            {totalAdvancesPaid > 0 && openBalance === 0 && (
              <Badge variant="success" className="gap-1">
                <CheckCircle2 className="h-3 w-3" />
                Fully Settled
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <User className="h-3.5 w-3.5" />
              {employee.employee_code} • <strong className="text-foreground">{employee.designation}</strong>
            </span>
            {employee.phone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="h-3.5 w-3.5" />
                {employee.phone}
              </span>
            )}
          </div>
        </div>

        {canManage && (
          <div className="flex flex-wrap gap-2">
            {(empAdvances.length > 0 || empRepayments.length > 0) && (
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() =>
                  setDeleteTarget({
                    kind: "clear_all",
                    id: employee.id,
                    amount: totalAdvancesPaid,
                    details: `All ${empAdvances.length} advance(s) & ${empRepayments.length} settlement(s) for ${employee.full_name}`,
                  })
                }
              >
                <Trash2 className="h-4 w-4" />
                Clear Advance History
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setPayAdvOpen(true)}>
              <Plus className="h-4 w-4" />
              Pay Advance
            </Button>
            <Button
              size="sm"
              disabled={openBalance <= 0}
              onClick={() => {
                setSettleAmount(String(openBalance));
                setSettleDate(todayStr);
                setSettleOpen(true);
              }}
            >
              <CheckCircle2 className="h-4 w-4" />
              Settle Advance
            </Button>
          </div>
        )}
      </div>

      {/* 4 Summary KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Advances Paid</CardDescription>
            <CardTitle className="text-2xl">{formatCurrency(totalAdvancesPaid)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Retaken via Salary</CardDescription>
            <CardTitle className="text-2xl text-emerald-500">
              {formatCurrency(retakenInSalary)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Directly Settled</CardDescription>
            <CardTitle className="text-2xl text-emerald-500">
              {formatCurrency(directlySettled)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Open Balance Remaining</CardDescription>
            <CardTitle
              className={`text-2xl ${openBalance > 0 ? "text-amber-500" : "text-emerald-500"}`}
            >
              {formatCurrency(openBalance)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Complete Advance & Settlement Ledger for this Worker */}
      <Card>
        <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle className="text-base">
              {employee.full_name} — Advance & Settlement History
            </CardTitle>
            <CardDescription>
              Edit, settle, or delete advances paid to {employee.full_name}.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-border bg-muted/40 p-1">
              {(
                [
                  { id: "all", label: "All History" },
                  { id: "advance", label: "Advances Paid" },
                  { id: "settlements", label: "Settlements / Retaken" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    filter === tab.id
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-44">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search notes..."
                className="h-9 pl-9"
              />
            </div>

            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                exportToExcel(
                  employee.full_name,
                  `Advance_${employee.employee_code}`,
                  [
                    { header: "Date", accessor: (r) => r.date },
                    {
                      header: "Type",
                      accessor: (r) =>
                        r.kind === "advance"
                          ? "Advance Paid"
                          : r.kind === "settlement"
                          ? "Direct Settlement"
                          : "Retaken in Salary",
                    },
                    { header: "Details", accessor: (r) => r.details },
                    { header: "Method", accessor: (r) => r.method.toUpperCase() },
                    { header: "Amount", accessor: (r) => r.amount },
                    {
                      header: "Remaining",
                      accessor: (r) => (r.kind === "advance" ? r.remaining : "-"),
                    },
                  ],
                  ledgerItems
                )
              }
            >
              <FileSpreadsheet className="h-4 w-4" />
              Excel
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                exportToPdf(
                  `${employee.full_name} — Advance Statement`,
                  `${employee.employee_code} • ${employee.designation}`,
                  `Advance_${employee.employee_code}`,
                  [
                    { header: "Date", accessor: (r) => r.date },
                    {
                      header: "Type",
                      accessor: (r) =>
                        r.kind === "advance"
                          ? "Advance Paid"
                          : r.kind === "settlement"
                          ? "Direct Settlement"
                          : "Salary Deduction",
                    },
                    { header: "Details", accessor: (r) => r.details },
                    { header: "Method", accessor: (r) => r.method.toUpperCase() },
                    { header: "Amount", accessor: (r) => formatCurrency(r.amount) },
                  ],
                  ledgerItems,
                  [
                    { label: "Total Paid", value: formatCurrency(totalAdvancesPaid) },
                    { label: "Retaken/Settled", value: formatCurrency(retakenInSalary + directlySettled) },
                    { label: "Open Balance", value: formatCurrency(openBalance) },
                  ]
                )
              }
            >
              <Download className="h-4 w-4" />
              PDF
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          {ledgerItems.length === 0 ? (
            <EmptyState
              icon={HandCoins}
              title={`No advance history yet for ${employee.full_name}`}
              description="Click Pay Advance to record money paid to this worker."
              action={
                canManage ? (
                  <Button onClick={() => setPayAdvOpen(true)}>
                    <Plus className="h-4 w-4" />
                    Pay Advance
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Details / Notes</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead className="text-right">Remaining</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  {canManage && <TableHead className="text-right">Manage</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledgerItems.map((item) => (
                  <TableRow key={`${item.kind}-${item.id}`}>
                    <TableCell className="whitespace-nowrap">{formatDate(item.date)}</TableCell>
                    <TableCell>
                      {item.kind === "advance" ? (
                        <Badge variant="warning" className="gap-1">
                          <ArrowUpRight className="h-3 w-3" />
                          Advance Paid
                        </Badge>
                      ) : (
                        <Badge variant="success" className="gap-1">
                          <ArrowDownLeft className="h-3 w-3" />
                          {item.kind === "settlement" ? "Settled" : "Retaken in Salary"}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[280px] text-xs font-medium">
                      {item.details}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="uppercase">
                        {item.method.replace("_", " ")}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right text-xs">
                      {item.kind === "advance" ? (
                        item.remaining > 0 ? (
                          <span className="font-semibold text-amber-500">
                            {formatCurrency(item.remaining)}
                          </span>
                        ) : (
                          <span className="text-emerald-500">Settled</span>
                        )
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell
                      className={`text-right font-semibold ${
                        item.kind === "advance" ? "text-amber-500" : "text-emerald-500"
                      }`}
                    >
                      {item.kind === "advance" ? "+" : "-"}
                      {formatCurrency(item.amount)}
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        {item.kind === "advance" ? (
                          <div className="inline-flex gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setEditAdv(item.raw);
                                setEditAmount(String(item.raw.amount));
                                setEditRemaining(String(item.raw.remaining_amount));
                                setEditDate(item.raw.advance_date);
                                setEditMethod(item.raw.payment_method);
                                setEditRef(item.raw.reference_number || "");
                                setEditRemarks(item.raw.remarks || "");
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              onClick={() =>
                                setDeleteTarget({
                                  kind: "advance",
                                  id: item.id,
                                  amount: item.amount,
                                  details: item.details,
                                })
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        ) : item.kind === "settlement" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            onClick={() =>
                              setDeleteTarget({
                                kind: "settlement",
                                id: item.id,
                                amount: item.amount,
                                details: item.details,
                              })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            onClick={() =>
                              setDeleteTarget({
                                kind: "salary_deduction",
                                id: item.id,
                                amount: item.amount,
                                details: item.details,
                              })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Pay Advance Dialog */}
      <Dialog open={payAdvOpen} onOpenChange={setPayAdvOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pay Advance • {employee.full_name}</DialogTitle>
            <DialogDescription>
              Paid advance is added to {employee.full_name}&apos;s open balance and posted to Company Accounts → Expenses.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={advForm.handleSubmit((vals) => giveAdvMutation.mutate(vals))} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Advance Amount (₹)</Label>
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
                  <SelectItem value="upi">UPI</SelectItem>
                  <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                  <SelectItem value="cheque">Cheque</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Remarks / Purpose</Label>
              <Textarea rows={2} placeholder="Optional reason..." {...advForm.register("remarks")} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPayAdvOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={giveAdvMutation.isPending}>
                {giveAdvMutation.isPending ? "Saving..." : "Save Advance"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Settle Advance Dialog */}
      <Dialog open={settleOpen} onOpenChange={setSettleOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Settle Advance • {employee.full_name}</DialogTitle>
            <DialogDescription>
              Open Advance Balance: {formatCurrency(openBalance)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <Label>Settlement Amount (₹)</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => setSettleAmount(String(openBalance))}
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
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Settlement Date</Label>
                <Input type="date" value={settleDate} onChange={(e) => setSettleDate(e.target.value)} />
              </div>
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
            <Button variant="outline" onClick={() => setSettleOpen(false)}>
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

      {/* Edit / Manage Advance Dialog */}
      <Dialog open={Boolean(editAdv)} onOpenChange={(o) => !o && setEditAdv(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Manage Advance Payment • {employee.full_name}</DialogTitle>
            <DialogDescription>
              Edit amount paid, open remaining balance, date, method, or remarks.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Total Advance Paid (₹)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={editAmount}
                  onChange={(e) => {
                    const nextAmt = Number(e.target.value) || 0;
                    setEditAmount(e.target.value);
                    if (editAdv) {
                      const settled = Math.max(
                        0,
                        Number(editAdv.amount) - Number(editAdv.remaining_amount)
                      );
                      setEditRemaining(String(Math.max(0, nextAmt - settled)));
                    }
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Open Remaining Balance (₹)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={editRemaining}
                  onChange={(e) => setEditRemaining(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Advance Date</Label>
                <Input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Payment Method</Label>
                <Select
                  value={editMethod}
                  onValueChange={(v) => setEditMethod(v as PaymentMethod)}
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
              <Input value={editRef} onChange={(e) => setEditRef(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Remarks</Label>
              <Textarea rows={2} value={editRemarks} onChange={(e) => setEditRemarks(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditAdv(null)}>
              Cancel
            </Button>
            <Button onClick={() => updateAdvMutation.mutate()} disabled={updateAdvMutation.isPending}>
              {updateAdvMutation.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm Delete */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {deleteTarget?.kind === "clear_all"
                ? "Clear All Employee Advance History"
                : deleteTarget?.kind === "advance"
                ? "Delete Labour Advance"
                : deleteTarget?.kind === "salary_deduction"
                ? "Delete Salary Deduction Payout"
                : "Delete Settlement"}
            </DialogTitle>
            <DialogDescription>
              {deleteTarget?.kind === "clear_all"
                ? `Permanently delete ${deleteTarget.details}? Cash/UPI accounts linked to standalone advances will also be restored.`
                : deleteTarget?.kind === "salary_deduction"
                ? `Deleting this salary payout record (${formatCurrency(deleteTarget?.amount || 0)} advance retaken) will remove that payout and restore the worker's open advance balance.`
                : `Delete this ${deleteTarget?.kind} of ${formatCurrency(deleteTarget?.amount || 0)} (${deleteTarget?.details})? Open balance and Cash/UPI accounts will be restored.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending ? "Deleting..." : "Confirm Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
