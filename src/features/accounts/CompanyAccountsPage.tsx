import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { format } from "date-fns";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Smartphone,
  Trash2,
  Wallet,
} from "lucide-react";
import { Link } from "react-router-dom";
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
  deleteAccountEntry,
  listAccountTransactions,
  listFinancialAccounts,
  recordSimpleAccountEntry,
  reverseCompanyTransaction,
  updateSimpleAccountEntry,
} from "@/services/financeService";
import type { AccountTransaction } from "@/types/database";

const simpleEntrySchema = z.object({
  date: z.string().min(1, "Date is required"),
  entry_type: z.enum(["income", "operating_expense"]),
  particulars: z.string().min(2, "Particulars is required"),
  payment_mode: z.enum(["cash", "upi"]),
  amount: z.coerce.number().positive("Amount must be greater than 0"),
  notes: z.string().optional(),
});

type SimpleEntryForm = z.infer<typeof simpleEntrySchema>;

function isIncomeTx(tx: AccountTransaction): boolean {
  return tx.transaction_type === "income" || tx.transaction_type === "customer_payment";
}

function getModeLabel(method: AccountTransaction["payment_method"]): string {
  if (method === "cash") return "Cash";
  if (method === "upi") return "UPI";
  return method.replace(/_/g, " ").toUpperCase();
}

export function CompanyAccountsPage() {
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"all" | "income" | "operating_expense">("all");
  const [modeFilter, setModeFilter] = useState<"all" | "cash" | "upi">("all");
  const [search, setSearch] = useState("");

  const [entryDialogOpen, setEntryDialogOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<AccountTransaction | null>(null);

  const [reverseTx, setReverseTx] = useState<AccountTransaction | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [deleteTx, setDeleteTx] = useState<AccountTransaction | null>(null);

  const { data: accounts = [] } = useQuery({
    queryKey: ["financial-accounts"],
    queryFn: listFinancialAccounts,
  });

  const { data: transactions = [], isLoading } = useQuery({
    queryKey: ["account-transactions"],
    queryFn: () => listAccountTransactions(),
  });

  const form = useForm<SimpleEntryForm>({
    resolver: zodResolver(simpleEntrySchema),
    defaultValues: {
      date: format(new Date(), "yyyy-MM-dd"),
      entry_type: "income",
      particulars: "",
      payment_mode: "cash",
      amount: 0,
      notes: "",
    },
  });

  const entryType = form.watch("entry_type");
  const paymentMode = form.watch("payment_mode");

  const invalidateFinance = () => {
    queryClient.invalidateQueries({ queryKey: ["account-transactions"] });
    queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
    queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
  };

  const saveMutation = useMutation({
    mutationFn: async (vals: SimpleEntryForm) => {
      if (editingTx) {
        return updateSimpleAccountEntry({
          transaction_id: editingTx.id,
          ...vals,
        });
      }
      return recordSimpleAccountEntry(vals);
    },
    onSuccess: (_data, vals) => {
      toast.success(
        editingTx
          ? "Account entry updated."
          : `${vals.entry_type === "income" ? "Income" : "Expense"} recorded under ${vals.payment_mode.toUpperCase()}.`
      );
      invalidateFinance();
      setEntryDialogOpen(false);
      setEditingTx(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to save entry"),
  });

  const reverseMutation = useMutation({
    mutationFn: () => reverseCompanyTransaction(reverseTx!.id, reverseReason),
    onSuccess: () => {
      toast.success("Entry reversed with audit trail preserved.");
      invalidateFinance();
      queryClient.invalidateQueries({ queryKey: ["lenders"] });
      queryClient.invalidateQueries({ queryKey: ["lender-ledger"] });
      setReverseTx(null);
      setReverseReason("");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to reverse entry"),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteAccountEntry(deleteTx!.id),
    onSuccess: () => {
      toast.success("Account entry deleted and balances updated.");
      invalidateFinance();
      queryClient.invalidateQueries({ queryKey: ["lenders"] });
      queryClient.invalidateQueries({ queryKey: ["lender-ledger"] });
      setDeleteTx(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to delete entry"),
  });

  const openNewDialog = (type: "income" | "operating_expense") => {
    setEditingTx(null);
    form.reset({
      date: format(new Date(), "yyyy-MM-dd"),
      entry_type: type,
      particulars: "",
      payment_mode: "cash",
      amount: 0,
      notes: "",
    });
    setEntryDialogOpen(true);
  };

  const openEditDialog = (tx: AccountTransaction) => {
    setEditingTx(tx);
    form.reset({
      date: tx.transaction_date,
      entry_type: isIncomeTx(tx) ? "income" : "operating_expense",
      particulars: tx.description,
      payment_mode: tx.payment_method === "cash" ? "cash" : "upi",
      amount: Number(tx.amount),
      notes: tx.notes || "",
    });
    setEntryDialogOpen(true);
  };

  const activeTransactions = useMemo(
    () => transactions.filter((t) => !t.is_reversed && !t.reversed_transaction_id),
    [transactions]
  );

  const totalIncome = useMemo(
    () =>
      activeTransactions
        .filter((t) => isIncomeTx(t))
        .reduce((sum, t) => sum + Number(t.amount || 0), 0),
    [activeTransactions]
  );

  const totalExpenses = useMemo(
    () =>
      activeTransactions
        .filter((t) => !isIncomeTx(t) && t.direction === "outflow")
        .reduce((sum, t) => sum + Number(t.amount || 0), 0),
    [activeTransactions]
  );

  const cashBalance = accounts
    .filter((a) => a.account_type === "cash")
    .reduce((sum, a) => sum + Number(a.current_balance || 0), 0);

  const upiBalance = accounts
    .filter((a) => a.account_type === "bank")
    .reduce((sum, a) => sum + Number(a.current_balance || 0), 0);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      if (tab === "income" && !isIncomeTx(t)) return false;
      if (tab === "operating_expense" && (isIncomeTx(t) || t.direction !== "outflow")) return false;
      if (modeFilter === "cash" && t.payment_method !== "cash") return false;
      if (modeFilter === "upi" && t.payment_method === "cash") return false;
      if (!q) return true;
      return (
        t.description.toLowerCase().includes(q) ||
        (t.notes || "").toLowerCase().includes(q) ||
        (t.lender?.company_name || "").toLowerCase().includes(q)
      );
    });
  }, [transactions, tab, modeFilter, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Company Accounts</h1>
          <p className="text-xs text-muted-foreground">
            Simple Income & Expense book by Cash or UPI. Payments recorded under Businesses appear here in Expenses automatically.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              exportToExcel(
                "Accounts",
                "Company_Accounts",
                [
                  { header: "Date", accessor: (t) => t.transaction_date },
                  { header: "Type", accessor: (t) => (isIncomeTx(t) ? "Income" : "Expense") },
                  { header: "Particulars", accessor: (t) => t.description },
                  { header: "Mode", accessor: (t) => getModeLabel(t.payment_method) },
                  { header: "Amount", accessor: (t) => Number(t.amount) },
                  { header: "Lender", accessor: (t) => t.lender?.company_name || "" },
                  { header: "Status", accessor: (t) => (t.is_reversed ? "Reversed" : "Active") },
                ],
                filtered
              )
            }
          >
            <FileSpreadsheet className="h-4 w-4" />
            Excel
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              exportToPdf(
                "Company Accounts Statement",
                `ASM INTERIORS • ${tab === "all" ? "Income & Expenses" : tab === "income" ? "Income" : "Expenses"}`,
                "Company_Accounts",
                [
                  { header: "Date", accessor: (t) => t.transaction_date },
                  { header: "Type", accessor: (t) => (isIncomeTx(t) ? "Income" : "Expense") },
                  { header: "Particulars", accessor: (t) => t.description },
                  { header: "Mode", accessor: (t) => getModeLabel(t.payment_method) },
                  { header: "Amount", accessor: (t) => formatCurrency(Number(t.amount)) },
                ],
                filtered,
                [
                  { label: "Total Income", value: formatCurrency(totalIncome) },
                  { label: "Total Expenses", value: formatCurrency(totalExpenses) },
                  { label: "Cash Balance", value: formatCurrency(cashBalance) },
                  { label: "UPI Balance", value: formatCurrency(upiBalance) },
                ]
              )
            }
          >
            <Download className="h-4 w-4" />
            PDF
          </Button>
          <Button size="sm" onClick={() => openNewDialog("income")}>
            <Plus className="h-4 w-4" />
            Add Income
          </Button>
          <Button size="sm" variant="destructive" onClick={() => openNewDialog("operating_expense")}>
            <Plus className="h-4 w-4" />
            Add Expense
          </Button>
        </div>
      </div>

      {/* 4 Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Income</CardTitle>
            <ArrowDownLeft className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold text-emerald-500">{formatCurrency(totalIncome)}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Expenses</CardTitle>
            <ArrowUpRight className="h-4 w-4 text-rose-500" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold text-rose-500">{formatCurrency(totalExpenses)}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Cash Balance</CardTitle>
            <Wallet className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{formatCurrency(cashBalance)}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">UPI Balance</CardTitle>
            <Smartphone className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{formatCurrency(upiBalance)}</p>
          </CardContent>
        </Card>
      </div>

      {/* Transactions Book */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Income & Expense Entries</CardTitle>
            <CardDescription>
              {filtered.length} entr{filtered.length === 1 ? "y" : "ies"} shown
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-border bg-muted/40 p-1">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "income", label: "Income" },
                  { id: "operating_expense", label: "Expenses" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    tab === item.id
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <Select value={modeFilter} onValueChange={(v) => setModeFilter(v as "all" | "cash" | "upi")}>
              <SelectTrigger className="w-[120px]">
                <SelectValue placeholder="Mode" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Modes</SelectItem>
                <SelectItem value="cash">Cash</SelectItem>
                <SelectItem value="upi">UPI</SelectItem>
              </SelectContent>
            </Select>

            <div className="relative w-56">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search particulars..."
                className="pl-9"
              />
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              Loading account entries...
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={Wallet}
              title="No account entries yet"
              description="Use Add Income or Add Expense to record Cash or UPI particulars."
              action={
                <Button size="sm" onClick={() => openNewDialog("income")}>
                  <Plus className="h-4 w-4" />
                  Add Income
                </Button>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Particulars</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((tx) => {
                  const income = isIncomeTx(tx);
                  const isLenderSynced = Boolean(tx.lender_id);
                  return (
                    <TableRow key={tx.id} className={tx.is_reversed ? "opacity-55" : undefined}>
                      <TableCell className="whitespace-nowrap text-xs">
                        {formatDate(tx.transaction_date)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={income ? "success" : "destructive"}>
                          {income ? "Income" : "Expense"}
                        </Badge>
                        {tx.is_reversed && (
                          <Badge variant="outline" className="ml-1.5 text-[10px]">
                            Reversed
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="max-w-[300px]">
                        <p className="font-medium leading-tight">{tx.description}</p>
                        {isLenderSynced && (
                          <p className="mt-0.5 text-[11px] text-primary">
                            Business Payment • {tx.lender?.company_name || "Synced"}
                          </p>
                        )}
                        {!isLenderSynced && tx.notes && (
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                            {tx.notes}
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={tx.payment_method === "cash" ? "secondary" : "info"}>
                          {getModeLabel(tx.payment_method)}
                        </Badge>
                      </TableCell>
                      <TableCell
                        className={`text-right font-semibold ${
                          income ? "text-emerald-500" : "text-rose-500"
                        }`}
                      >
                        {income ? "+" : "-"}
                        {formatCurrency(Number(tx.amount))}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          {tx.is_reversed ? (
                            <span className="mr-1 text-[11px] text-muted-foreground">Reversed</span>
                          ) : isLenderSynced ? (
                            <Button asChild size="sm" variant="ghost" className="text-xs text-primary">
                              <Link to={`/owner/businesses/${tx.lender_id}`}>Open Business</Link>
                            </Button>
                          ) : (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => openEditDialog(tx)}
                                title="Edit entry"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setReverseTx(tx)}
                                title="Reverse entry"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            onClick={() => setDeleteTx(tx)}
                            title="Delete entry"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Add / Edit Income or Expense Dialog */}
      <Dialog
        open={entryDialogOpen}
        onOpenChange={(open) => {
          setEntryDialogOpen(open);
          if (!open) setEditingTx(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingTx
                ? "Edit Account Entry"
                : entryType === "income"
                ? "Add Income"
                : "Add Expense"}
            </DialogTitle>
            <DialogDescription>
              Enter Date, Particulars, Cash or UPI mode, and Amount.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={form.handleSubmit((vals) => saveMutation.mutate(vals))} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => form.setValue("entry_type", "income")}
                  className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                    entryType === "income"
                      ? "border-emerald-500 bg-emerald-500/15 text-emerald-500"
                      : "border-border text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <ArrowDownLeft className="h-4 w-4" />
                  Income
                </button>
                <button
                  type="button"
                  onClick={() => form.setValue("entry_type", "operating_expense")}
                  className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                    entryType === "operating_expense"
                      ? "border-rose-500 bg-rose-500/15 text-rose-500"
                      : "border-border text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <ArrowUpRight className="h-4 w-4" />
                  Expense
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Date</Label>
              <Input type="date" {...form.register("date")} />
              {form.formState.errors.date && (
                <p className="text-xs text-destructive">{form.formState.errors.date.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Particulars</Label>
              <Input
                placeholder={
                  entryType === "income"
                    ? "e.g. Client advance - Villa Kitchen"
                    : "e.g. Plywood & hardware purchase"
                }
                {...form.register("particulars")}
              />
              {form.formState.errors.particulars && (
                <p className="text-xs text-destructive">
                  {form.formState.errors.particulars.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Payment Mode</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => form.setValue("payment_mode", "cash")}
                  className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                    paymentMode === "cash"
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <Wallet className="h-4 w-4" />
                  Cash
                </button>
                <button
                  type="button"
                  onClick={() => form.setValue("payment_mode", "upi")}
                  className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                    paymentMode === "upi"
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <Smartphone className="h-4 w-4" />
                  UPI
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Amount (₹)</Label>
              <Input
                type="number"
                step="0.01"
                placeholder="0.00"
                {...form.register("amount")}
              />
              {form.formState.errors.amount && (
                <p className="text-xs text-destructive">{form.formState.errors.amount.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Notes (Optional)</Label>
              <Textarea rows={2} placeholder="Any extra remarks..." {...form.register("notes")} />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEntryDialogOpen(false);
                  setEditingTx(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending
                  ? "Saving..."
                  : editingTx
                  ? "Save Changes"
                  : entryType === "income"
                  ? "Save Income"
                  : "Save Expense"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reverse Entry Dialog */}
      <Dialog open={Boolean(reverseTx)} onOpenChange={(open) => !open && setReverseTx(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reverse Account Entry</DialogTitle>
            <DialogDescription>
              Reversing &ldquo;{reverseTx?.description}&rdquo; ({formatCurrency(Number(reverseTx?.amount || 0))}) restores your Cash/UPI balance while preserving history.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Reason for reversal</Label>
            <Textarea
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="Explain why this entry is being reversed..."
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReverseTx(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!reverseReason.trim() || reverseMutation.isPending}
              onClick={() => reverseMutation.mutate()}
            >
              {reverseMutation.isPending ? "Reversing..." : "Confirm Reversal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Entry Confirmation Dialog */}
      <Dialog open={Boolean(deleteTx)} onOpenChange={(open) => !open && setDeleteTx(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Account Entry</DialogTitle>
            <DialogDescription>
              Are you sure you want to permanently delete &ldquo;{deleteTx?.description}&rdquo; (
              {formatCurrency(Number(deleteTx?.amount || 0))})?
              {" "}Your Cash / UPI balance will be restored automatically
              {deleteTx?.lender_id
                ? ", and the matching payment in Businesses will also be removed with its remaining balance restored."
                : "."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTx(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete Entry"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
