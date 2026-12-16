import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Building2,
  Download,
  FileSpreadsheet,
  Landmark,
  Plus,
  RotateCcw,
  Search,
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
import { Textarea } from "@/components/ui/textarea";
import { companyTransactionSchema, financialAccountSchema } from "@/lib/validations";
import { formatCurrency, formatDate } from "@/lib/utils";
import { exportToExcel, exportToPdf } from "@/services/exportService";
import {
  createFinancialAccount,
  listAccountTransactions,
  listFinancialAccounts,
  listTransactionCategories,
  recordCompanyTransaction,
  reverseCompanyTransaction,
  updateTransactionMetadata,
} from "@/services/financeService";
import { listLenders } from "@/services/lenderService";
import { uploadAttachment } from "@/services/notificationService";
import { useAuthStore } from "@/stores/authStore";
import type { AccountTransaction } from "@/types/database";
import type { z } from "zod";

type AccountForm = z.infer<typeof financialAccountSchema>;
type TxForm = z.infer<typeof companyTransactionSchema>;

export function CompanyAccountsPage() {
  const queryClient = useQueryClient();
  const profile = useAuthStore((s) => s.profile);

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [accountOpen, setAccountOpen] = useState(false);
  const [txOpen, setTxOpen] = useState(false);
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [editTx, setEditTx] = useState<AccountTransaction | null>(null);
  const [editDesc, setEditDesc] = useState("");
  const [editRef, setEditRef] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [reverseTx, setReverseTx] = useState<AccountTransaction | null>(null);
  const [reverseReason, setReverseReason] = useState("");

  const { data: accounts = [] } = useQuery({
    queryKey: ["financial-accounts"],
    queryFn: listFinancialAccounts,
  });

  const { data: categories = [] } = useQuery({
    queryKey: ["transaction-categories"],
    queryFn: listTransactionCategories,
  });

  const { data: lenders = [] } = useQuery({
    queryKey: ["lenders"],
    queryFn: listLenders,
  });

  const { data: transactions = [], isLoading } = useQuery({
    queryKey: ["account-transactions"],
    queryFn: () => listAccountTransactions(),
  });

  const accForm = useForm<AccountForm>({
    resolver: zodResolver(financialAccountSchema),
    defaultValues: {
      account_name: "",
      account_type: "bank",
      bank_name: "",
      account_number_masked: "",
      opening_balance: 0,
    },
  });

  const txForm = useForm<TxForm>({
    resolver: zodResolver(companyTransactionSchema),
    defaultValues: {
      transaction_date: format(new Date(), "yyyy-MM-dd"),
      transaction_type: "income",
      amount: 0,
      description: "",
      category_name: "",
      payment_method: "bank_transfer",
      financial_account_id: "",
      destination_account_id: "",
      lender_id: "",
      vendor_name: "",
      reference_number: "",
      notes: "",
    },
  });

  const watchType = txForm.watch("transaction_type");
  const needsLender =
    watchType === "loan_received" ||
    watchType === "loan_repayment" ||
    watchType === "interest_payment";

  const createAccMutation = useMutation({
    mutationFn: (vals: AccountForm) => createFinancialAccount(vals, profile!.id),
    onSuccess: () => {
      toast.success("Financial account created.");
      queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      accForm.reset();
      setAccountOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to create account"),
  });

  const recordTxMutation = useMutation({
    mutationFn: async (vals: TxForm) => {
      const urls: string[] = [];
      if (attachmentFile) {
        urls.push(await uploadAttachment(attachmentFile, "transactions"));
      }
      return recordCompanyTransaction({
        ...vals,
        destination_account_id: vals.destination_account_id || undefined,
        lender_id: vals.lender_id || undefined,
        attachment_urls: urls,
      });
    },
    onSuccess: () => {
      toast.success("Transaction recorded & synced across accounts and lenders.");
      queryClient.invalidateQueries({ queryKey: ["account-transactions"] });
      queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["lenders"] });
      queryClient.invalidateQueries({ queryKey: ["lender-ledger"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      txForm.reset();
      setAttachmentFile(null);
      setTxOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Transaction failed"),
  });

  const reverseMutation = useMutation({
    mutationFn: () => reverseCompanyTransaction(reverseTx!.id, reverseReason),
    onSuccess: () => {
      toast.success("Transaction reversed with audit trail preserved.");
      queryClient.invalidateQueries({ queryKey: ["account-transactions"] });
      queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["lenders"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      setReverseTx(null);
      setReverseReason("");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Reversal failed"),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      if (typeFilter !== "all" && t.transaction_type !== typeFilter) return false;
      if (!q) return true;
      return (
        t.transaction_code.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        (t.reference_number || "").toLowerCase().includes(q) ||
        (t.lender?.company_name || "").toLowerCase().includes(q)
      );
    });
  }, [transactions, search, typeFilter]);

  const cashTotal = accounts
    .filter((a) => a.account_type === "cash")
    .reduce((s, a) => s + Number(a.current_balance || 0), 0);
  const bankTotal = accounts
    .filter((a) => a.account_type === "bank")
    .reduce((s, a) => s + Number(a.current_balance || 0), 0);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTx) return;
    try {
      await updateTransactionMetadata(editTx.id, {
        description: editDesc,
        reference_number: editRef,
        notes: editNotes,
      });
      toast.success("Transaction details updated.");
      queryClient.invalidateQueries({ queryKey: ["account-transactions"] });
      setEditTx(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Company Accounts & Ledger</h1>
          <p className="text-xs text-muted-foreground">
            Owner-only cash & bank accounts with atomic lender synchronization and auditable reversals.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              exportToExcel(
                "Transactions",
                "Company_Transactions",
                [
                  { header: "Code", accessor: (t) => t.transaction_code },
                  { header: "Date", accessor: (t) => t.transaction_date },
                  { header: "Type", accessor: (t) => t.transaction_type },
                  { header: "Description", accessor: (t) => t.description },
                  { header: "Account", accessor: (t) => t.financial_account?.account_name || "" },
                  { header: "Amount", accessor: (t) => Number(t.amount) },
                  { header: "Lender", accessor: (t) => t.lender?.company_name || "" },
                  { header: "Status", accessor: (t) => (t.is_reversed ? "Reversed" : "Active") },
                ],
                filtered
              )
            }
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export Excel
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              exportToPdf(
                "Company Financial Statement",
                `Cash Balance: ${formatCurrency(cashTotal)} | Bank Balance: ${formatCurrency(bankTotal)}`,
                "Company_Statement",
                [
                  { header: "Code", accessor: (t) => t.transaction_code },
                  { header: "Date", accessor: (t) => formatDate(t.transaction_date) },
                  { header: "Type", accessor: (t) => t.transaction_type.replace(/_/g, " ") },
                  { header: "Description", accessor: (t) => t.description },
                  { header: "Account", accessor: (t) => t.financial_account?.account_name || "" },
                  { header: "Amount", accessor: (t) => formatCurrency(t.amount) },
                ],
                filtered
              )
            }
          >
            <Download className="h-4 w-4" />
            Export PDF
          </Button>
          <Button variant="outline" size="sm" onClick={() => setAccountOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Cash / Bank Account
          </Button>
          <Button size="sm" onClick={() => setTxOpen(true)}>
            <Plus className="h-4 w-4" />
            Record Transaction
          </Button>
        </div>
      </div>

      {/* Cash & Bank Accounts Overview */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-primary/30">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Total Cash Balance</span>
              <Wallet className="h-4 w-4 text-primary" />
            </div>
            <p className="mt-2 text-xl font-bold">{formatCurrency(cashTotal)}</p>
          </CardContent>
        </Card>
        <Card className="border-primary/30">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Total Bank Balance</span>
              <Landmark className="h-4 w-4 text-primary" />
            </div>
            <p className="mt-2 text-xl font-bold">{formatCurrency(bankTotal)}</p>
          </CardContent>
        </Card>
        {accounts.map((acc) => (
          <Card key={acc.id}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold truncate">{acc.account_name}</span>
                <Badge variant="outline" className="uppercase">
                  {acc.account_type}
                </Badge>
              </div>
              <p className="mt-2 text-lg font-bold">{formatCurrency(acc.current_balance)}</p>
              <p className="text-[11px] text-muted-foreground">
                Opening: {formatCurrency(acc.opening_balance)}
                {acc.bank_name ? ` • ${acc.bank_name}` : ""}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Search & Filter */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code, description, reference, or lender..."
              className="pl-8"
            />
          </div>
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger className="sm:w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              <SelectItem value="income">Income</SelectItem>
              <SelectItem value="customer_payment">Customer Payment</SelectItem>
              <SelectItem value="operating_expense">Operating Expense</SelectItem>
              <SelectItem value="vendor_payment">Vendor Payment</SelectItem>
              <SelectItem value="loan_received">Loan Received</SelectItem>
              <SelectItem value="loan_repayment">Loan Principal Repayment</SelectItem>
              <SelectItem value="interest_payment">Interest Payment</SelectItem>
              <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
              <SelectItem value="cash_transaction">Cash Transaction</SelectItem>
              <SelectItem value="other">Other</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {/* Transactions Ledger */}
      <Card>
        <CardHeader>
          <CardTitle>Transaction History ({filtered.length})</CardTitle>
          <CardDescription>
            Linked lender movements automatically update lender balances in a single atomic transaction.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="py-8 text-center text-xs text-muted-foreground">Loading ledger...</p>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="No transactions recorded"
              description="Add a financial account and record your first business transaction."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code & Date</TableHead>
                  <TableHead>Type & Description</TableHead>
                  <TableHead>Account & Method</TableHead>
                  <TableHead>Lender / Party</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((tx) => (
                  <TableRow key={tx.id} className={tx.is_reversed ? "opacity-60" : ""}>
                    <TableCell className="text-xs">
                      <p className="font-mono font-semibold">{tx.transaction_code}</p>
                      <p className="text-muted-foreground">{formatDate(tx.transaction_date)}</p>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="capitalize">
                          {tx.transaction_type.replace(/_/g, " ")}
                        </Badge>
                        {tx.is_reversed && <Badge variant="destructive">Reversed</Badge>}
                      </div>
                      <p className="mt-1 text-xs font-medium">{tx.description}</p>
                    </TableCell>
                    <TableCell className="text-xs">
                      <p>{tx.financial_account?.account_name}</p>
                      <p className="text-muted-foreground uppercase">
                        {tx.payment_method.replace("_", " ")}{" "}
                        {tx.reference_number ? `• ${tx.reference_number}` : ""}
                      </p>
                    </TableCell>
                    <TableCell className="text-xs">
                      {tx.lender?.company_name || tx.vendor_name || "—"}
                    </TableCell>
                    <TableCell
                      className={`text-sm font-semibold ${
                        tx.direction === "inflow"
                          ? "text-emerald-500"
                          : tx.direction === "outflow"
                          ? "text-amber-500"
                          : "text-sky-500"
                      }`}
                    >
                      {tx.direction === "inflow" ? "+" : tx.direction === "outflow" ? "-" : ""}
                      {formatCurrency(tx.amount)}
                    </TableCell>
                    <TableCell className="text-right">
                      {!tx.is_reversed && !tx.reversed_transaction_id && (
                        <div className="flex justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditTx(tx);
                              setEditDesc(tx.description);
                              setEditRef(tx.reference_number || "");
                              setEditNotes(tx.notes || "");
                            }}
                          >
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setReverseTx(tx)}
                            title="Reverse Transaction"
                          >
                            <RotateCcw className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Add Financial Account Modal */}
      <Dialog open={accountOpen} onOpenChange={setAccountOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Cash / Bank Account</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={accForm.handleSubmit((v) => createAccMutation.mutate(v))}
            className="space-y-3"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Account Name</Label>
                <Input {...accForm.register("account_name")} placeholder="e.g. HDFC Current Account" />
              </div>
              <div className="space-y-1.5">
                <Label>Account Type</Label>
                <Select
                  value={accForm.watch("account_type")}
                  onValueChange={(v) => accForm.setValue("account_type", v as any)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bank">Bank Account</SelectItem>
                    <SelectItem value="cash">Cash Account</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Bank Name (optional)</Label>
                <Input {...accForm.register("bank_name")} />
              </div>
              <div className="space-y-1.5">
                <Label>Masked Account #</Label>
                <Input {...accForm.register("account_number_masked")} placeholder="•••• 4821" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Opening Balance (INR)</Label>
              <Input type="number" step="0.01" {...accForm.register("opening_balance")} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAccountOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createAccMutation.isPending}>
                Save Account
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record Transaction Modal */}
      <Dialog open={txOpen} onOpenChange={setTxOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Record Company Financial Transaction</DialogTitle>
            <DialogDescription>
              Selecting a lender for Loan Received, Loan Repayment, or Interest Payment automatically syncs that lender's ledger.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={txForm.handleSubmit((v) => recordTxMutation.mutate(v))}
            className="space-y-3"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Date</Label>
                <Input type="date" {...txForm.register("transaction_date")} />
              </div>
              <div className="space-y-1.5">
                <Label>Transaction Type</Label>
                <Select
                  value={watchType}
                  onValueChange={(v) => txForm.setValue("transaction_type", v as any)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="income">Income</SelectItem>
                    <SelectItem value="customer_payment">Customer Payment</SelectItem>
                    <SelectItem value="operating_expense">Operating Expense</SelectItem>
                    <SelectItem value="vendor_payment">Vendor Payment</SelectItem>
                    <SelectItem value="loan_received">Loan Received (Increases Lender Liability)</SelectItem>
                    <SelectItem value="loan_repayment">Loan Repayment (Principal - Reduces Lender)</SelectItem>
                    <SelectItem value="interest_payment">Interest Payment (Expense)</SelectItem>
                    <SelectItem value="bank_transfer">Bank / Internal Transfer</SelectItem>
                    <SelectItem value="cash_transaction">Cash Transaction</SelectItem>
                    <SelectItem value="other">Other Transaction</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Amount (INR)</Label>
                <Input type="number" step="0.01" {...txForm.register("amount")} />
              </div>
              <div className="space-y-1.5">
                <Label>Payment Method</Label>
                <Select
                  value={txForm.watch("payment_method")}
                  onValueChange={(v) => txForm.setValue("payment_method", v as any)}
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
              <div className="space-y-1.5">
                <Label>{watchType === "bank_transfer" ? "From Account" : "Financial Account"}</Label>
                <Select
                  value={txForm.watch("financial_account_id")}
                  onValueChange={(v) => txForm.setValue("financial_account_id", v)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select account" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.account_name} ({formatCurrency(a.current_balance)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {watchType === "bank_transfer" && (
                <div className="space-y-1.5">
                  <Label>Destination Account</Label>
                  <Select
                    value={txForm.watch("destination_account_id") || ""}
                    onValueChange={(v) => txForm.setValue("destination_account_id", v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select destination" />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.account_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {(watchType === "cash_transaction" || watchType === "other") && (
                <div className="space-y-1.5">
                  <Label>Cash Flow Direction</Label>
                  <Select
                    value={txForm.watch("direction") || "outflow"}
                    onValueChange={(v) => txForm.setValue("direction", v as any)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="inflow">Inflow (+)</SelectItem>
                      <SelectItem value="outflow">Outflow (-)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}

              {needsLender && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Select Lender / Credit Company (Automatic Ledger Sync)</Label>
                  <Select
                    value={txForm.watch("lender_id") || ""}
                    onValueChange={(v) => txForm.setValue("lender_id", v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Choose lender..." />
                    </SelectTrigger>
                    <SelectContent>
                      {lenders.map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          {l.lender_code} • {l.company_name} (Outstanding:{" "}
                          {formatCurrency(l.current_outstanding_balance)})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="space-y-1.5">
                <Label>Category</Label>
                <Input
                  list="asm-tx-categories"
                  {...txForm.register("category_name")}
                  placeholder="Select or enter category"
                />
                <datalist id="asm-tx-categories">
                  {categories.map((c) => (
                    <option key={c.id} value={c.name} />
                  ))}
                </datalist>
              </div>
              <div className="space-y-1.5">
                <Label>Reference Number</Label>
                <Input {...txForm.register("reference_number")} />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Description</Label>
              <Input {...txForm.register("description")} placeholder="Clear accounting description" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Vendor / Party Name (optional)</Label>
                <Input {...txForm.register("vendor_name")} />
              </div>
              <div className="space-y-1.5">
                <Label>Attachment (Invoice / Receipt)</Label>
                <Input type="file" onChange={(e) => setAttachmentFile(e.target.files?.[0] || null)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Notes</Label>
              <Textarea {...txForm.register("notes")} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTxOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={recordTxMutation.isPending}>
                {recordTxMutation.isPending ? "Posting..." : "Post Transaction"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Metadata Modal */}
      <Dialog open={Boolean(editTx)} onOpenChange={(o) => !o && setEditTx(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Notes • {editTx?.transaction_code}</DialogTitle>
            <DialogDescription>
              To preserve audit integrity, amounts cannot be edited directly—use Reversal to correct amounts.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Input value={editDesc} onChange={(e) => setEditDesc(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label>Reference Number</Label>
              <Input value={editRef} onChange={(e) => setEditRef(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Notes</Label>
              <Textarea value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditTx(null)}>
                Cancel
              </Button>
              <Button type="submit">Save Metadata</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reverse Transaction Modal */}
      <Dialog open={Boolean(reverseTx)} onOpenChange={(o) => !o && setReverseTx(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reverse {reverseTx?.transaction_code}?</DialogTitle>
            <DialogDescription>
              Creates an immutable compensating reversal entry and restores account and lender balances.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Label>Reason for Reversal</Label>
            <Textarea
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="e.g. Incorrect account selected or duplicate invoice"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReverseTx(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => reverseMutation.mutate()}
              disabled={!reverseReason.trim() || reverseMutation.isPending}
            >
              Confirm Reversal
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
