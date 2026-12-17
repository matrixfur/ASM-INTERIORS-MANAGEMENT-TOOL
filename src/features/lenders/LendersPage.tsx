import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { format } from "date-fns";
import {
  Building2,
  CheckCircle2,
  History,
  IndianRupee,
  Pencil,
  Plus,
  Search,
  Smartphone,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { formatCurrency, formatDate } from "@/lib/utils";
import {
  createLender,
  listLenderLedger,
  listLenders,
  recordLenderPayment,
  updateLenderCompany,
  updateLenderPayment,
} from "@/services/lenderService";
import { useAuthStore } from "@/stores/authStore";
import type { Lender, LoanPayment } from "@/types/database";

const companySchema = z.object({
  company_name: z.string().min(2, "Company name is required"),
  owner_name: z.string().min(2, "Owner name is required"),
  total_to_pay: z.coerce.number().min(0, "Amount must be 0 or greater"),
  phone: z.string().optional(),
  notes: z.string().optional(),
});

const paymentSchema = z.object({
  payment_date: z.string().min(1, "Date is required"),
  amount: z.coerce.number().positive("Paid amount must be greater than 0"),
  payment_mode: z.enum(["cash", "upi"]),
  notes: z.string().optional(),
});

type CompanyForm = z.infer<typeof companySchema>;
type PaymentForm = z.infer<typeof paymentSchema>;

export function LendersPage() {
  const queryClient = useQueryClient();
  const profile = useAuthStore((s) => s.profile);

  const [search, setSearch] = useState("");
  const [companyDialogOpen, setCompanyDialogOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Lender | null>(null);

  const [payCompany, setPayCompany] = useState<Lender | null>(null);
  const [historyCompanyId, setHistoryCompanyId] = useState<string | null>(null);
  const [editingPayment, setEditingPayment] = useState<LoanPayment | null>(null);

  const { data: lenders = [], isLoading } = useQuery({
    queryKey: ["lenders"],
    queryFn: listLenders,
  });

  const { data: ledger } = useQuery({
    queryKey: ["lender-ledger"],
    queryFn: () => listLenderLedger(),
  });

  const companyForm = useForm<CompanyForm>({
    resolver: zodResolver(companySchema),
    defaultValues: {
      company_name: "",
      owner_name: "",
      total_to_pay: 0,
      phone: "",
      notes: "",
    },
  });

  const paymentForm = useForm<PaymentForm>({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      payment_date: format(new Date(), "yyyy-MM-dd"),
      amount: 0,
      payment_mode: "upi",
      notes: "",
    },
  });

  const paymentMode = paymentForm.watch("payment_mode");

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["lenders"] });
    queryClient.invalidateQueries({ queryKey: ["lender-ledger"] });
    queryClient.invalidateQueries({ queryKey: ["account-transactions"] });
    queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
    queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
  };

  const saveCompanyMutation = useMutation({
    mutationFn: async (vals: CompanyForm) => {
      if (editingCompany) {
        return updateLenderCompany({
          lender_id: editingCompany.id,
          company_name: vals.company_name,
          owner_name: vals.owner_name,
          total_to_pay: vals.total_to_pay,
          phone: vals.phone,
          notes: vals.notes,
        });
      }
      return createLender(
        {
          company_name: vals.company_name,
          contact_person: vals.owner_name,
          opening_outstanding_balance: vals.total_to_pay,
          credit_limit: 0,
          interest_rate: 0,
          phone: vals.phone,
          notes: vals.notes,
        },
        profile!.id
      );
    },
    onSuccess: () => {
      toast.success(
        editingCompany
          ? "Company details updated."
          : "Lender company added successfully."
      );
      invalidateAll();
      setCompanyDialogOpen(false);
      setEditingCompany(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to save company"),
  });

  const savePaymentMutation = useMutation({
    mutationFn: async (vals: PaymentForm) => {
      if (editingPayment) {
        return updateLenderPayment({
          loan_payment_id: editingPayment.id,
          payment_date: vals.payment_date,
          amount: vals.amount,
          payment_mode: vals.payment_mode,
          notes: vals.notes,
        });
      }
      if (!payCompany) throw new Error("No company selected");
      return recordLenderPayment({
        lender_id: payCompany.id,
        payment_date: vals.payment_date,
        amount: vals.amount,
        payment_mode: vals.payment_mode,
        notes: vals.notes,
      });
    },
    onSuccess: () => {
      toast.success(
        editingPayment
          ? "Payment updated & synced with Accounts Expenses."
          : "Payment recorded & automatically added to Accounts → Expenses."
      );
      invalidateAll();
      setPayCompany(null);
      setEditingPayment(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Payment failed"),
  });

  const payments = ledger?.payments ?? [];

  const paidByLender = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of payments) {
      if (p.payment_type === "principal") {
        map.set(p.lender_id, (map.get(p.lender_id) || 0) + Number(p.amount || 0));
      }
    }
    return map;
  }, [payments]);

  const totalToPay = lenders.reduce(
    (sum, l) => sum + Number(l.opening_outstanding_balance || 0),
    0
  );
  const totalPaid = Array.from(paidByLender.values()).reduce((sum, v) => sum + v, 0);
  const totalRemaining = lenders.reduce(
    (sum, l) => sum + Number(l.current_outstanding_balance || 0),
    0
  );

  const filteredLenders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return lenders;
    return lenders.filter(
      (l) =>
        l.company_name.toLowerCase().includes(q) ||
        (l.contact_person || "").toLowerCase().includes(q) ||
        (l.phone || "").toLowerCase().includes(q)
    );
  }, [lenders, search]);

  const historyCompany = lenders.find((l) => l.id === historyCompanyId) || null;
  const historyPayments = historyCompany
    ? payments.filter((p) => p.lender_id === historyCompany.id)
    : [];

  const openAddCompany = () => {
    setEditingCompany(null);
    companyForm.reset({
      company_name: "",
      owner_name: "",
      total_to_pay: 0,
      phone: "",
      notes: "",
    });
    setCompanyDialogOpen(true);
  };

  const openEditCompany = (lender: Lender) => {
    setEditingCompany(lender);
    companyForm.reset({
      company_name: lender.company_name,
      owner_name: lender.contact_person || "",
      total_to_pay: Number(lender.opening_outstanding_balance || 0),
      phone: lender.phone || "",
      notes: lender.notes || "",
    });
    setCompanyDialogOpen(true);
  };

  const openEnterPayment = (lender: Lender) => {
    setEditingPayment(null);
    setPayCompany(lender);
    paymentForm.reset({
      payment_date: format(new Date(), "yyyy-MM-dd"),
      amount: Number(lender.current_outstanding_balance || 0),
      payment_mode: "upi",
      notes: "",
    });
  };

  const openEditPayment = (payment: LoanPayment) => {
    setPayCompany(null);
    setEditingPayment(payment);
    paymentForm.reset({
      payment_date: payment.payment_date,
      amount: Number(payment.amount),
      payment_mode: payment.payment_method === "cash" ? "cash" : "upi",
      notes: payment.notes || "",
    });
  };

  const paymentModalLender =
    payCompany ||
    (editingPayment ? lenders.find((l) => l.id === editingPayment.lender_id) || null : null);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Lenders & Credit Companies</h1>
          <p className="text-xs text-muted-foreground">
            Add companies you owe, enter or edit payments, and every payment automatically updates Accounts → Expenses.
          </p>
        </div>
        <Button onClick={openAddCompany}>
          <Plus className="h-4 w-4" />
          Add Company
        </Button>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Payment I Need to Pay</CardDescription>
            <CardTitle className="text-2xl">{formatCurrency(totalToPay)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Paid So Far</CardDescription>
            <CardTitle className="text-2xl text-emerald-500">{formatCurrency(totalPaid)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Remaining Balance to Pay</CardDescription>
            <CardTitle className="text-2xl text-rose-500">{formatCurrency(totalRemaining)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Companies Table */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Companies Ledger</CardTitle>
            <CardDescription>
              {filteredLenders.length} compan{filteredLenders.length === 1 ? "y" : "ies"} registered
            </CardDescription>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search company or owner..."
              className="pl-9"
            />
          </div>
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              Loading lender companies...
            </div>
          ) : filteredLenders.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="No lender companies yet"
              description="Click Add Company to enter the company name, owner, and the payment amount you need to pay."
              action={
                <Button onClick={openAddCompany}>
                  <Plus className="h-4 w-4" />
                  Add Company
                </Button>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Company Name</TableHead>
                  <TableHead>Owner Name</TableHead>
                  <TableHead className="text-right">Need To Pay</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Remaining</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredLenders.map((lender) => {
                  const paid = paidByLender.get(lender.id) || 0;
                  const remaining = Number(lender.current_outstanding_balance || 0);
                  const settled = remaining <= 0 && Number(lender.opening_outstanding_balance) > 0;
                  return (
                    <TableRow key={lender.id}>
                      <TableCell>
                        <p className="font-semibold">{lender.company_name}</p>
                        {lender.phone && (
                          <p className="text-xs text-muted-foreground">{lender.phone}</p>
                        )}
                      </TableCell>
                      <TableCell>{lender.contact_person || "—"}</TableCell>
                      <TableCell className="text-right font-medium">
                        {formatCurrency(Number(lender.opening_outstanding_balance || 0))}
                      </TableCell>
                      <TableCell className="text-right font-medium text-emerald-500">
                        {formatCurrency(paid)}
                      </TableCell>
                      <TableCell className="text-right">
                        {settled ? (
                          <Badge variant="success" className="gap-1">
                            <CheckCircle2 className="h-3 w-3" />
                            Paid Full
                          </Badge>
                        ) : (
                          <span className="font-semibold text-rose-500">
                            {formatCurrency(remaining)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <Button
                            size="sm"
                            disabled={remaining <= 0}
                            onClick={() => openEnterPayment(lender)}
                          >
                            <IndianRupee className="h-3.5 w-3.5" />
                            Enter Payment
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setHistoryCompanyId(lender.id)}
                          >
                            <History className="h-3.5 w-3.5" />
                            History
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => openEditCompany(lender)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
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

      {/* Add / Edit Company Dialog */}
      <Dialog
        open={companyDialogOpen}
        onOpenChange={(open) => {
          setCompanyDialogOpen(open);
          if (!open) setEditingCompany(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingCompany ? "Edit Company" : "Add Lender Company"}</DialogTitle>
            <DialogDescription>
              Enter the Company Name, Owner Name, and Payment You Need to Pay.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={companyForm.handleSubmit((vals) => saveCompanyMutation.mutate(vals))}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label>Company Name</Label>
              <Input placeholder="e.g. Sri Lakshmi Timbers" {...companyForm.register("company_name")} />
              {companyForm.formState.errors.company_name && (
                <p className="text-xs text-destructive">
                  {companyForm.formState.errors.company_name.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Owner Name</Label>
              <Input placeholder="e.g. Rajesh Kumar" {...companyForm.register("owner_name")} />
              {companyForm.formState.errors.owner_name && (
                <p className="text-xs text-destructive">
                  {companyForm.formState.errors.owner_name.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Payment I Need to Pay (₹)</Label>
              <Input
                type="number"
                step="0.01"
                placeholder="0.00"
                {...companyForm.register("total_to_pay")}
              />
              {companyForm.formState.errors.total_to_pay && (
                <p className="text-xs text-destructive">
                  {companyForm.formState.errors.total_to_pay.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Phone (Optional)</Label>
              <Input placeholder="+91 98765 43210" {...companyForm.register("phone")} />
            </div>

            <div className="space-y-1.5">
              <Label>Notes (Optional)</Label>
              <Textarea rows={2} placeholder="Any extra details..." {...companyForm.register("notes")} />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setCompanyDialogOpen(false);
                  setEditingCompany(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saveCompanyMutation.isPending}>
                {saveCompanyMutation.isPending
                  ? "Saving..."
                  : editingCompany
                  ? "Save Changes"
                  : "Add Company"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Enter / Edit Payment Dialog */}
      <Dialog
        open={Boolean(payCompany || editingPayment)}
        onOpenChange={(open) => {
          if (!open) {
            setPayCompany(null);
            setEditingPayment(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingPayment ? "Edit Payment" : "Enter Payment"}
            </DialogTitle>
            <DialogDescription>
              {paymentModalLender ? (
                <>
                  {paymentModalLender.company_name}
                  {paymentModalLender.contact_person ? ` (${paymentModalLender.contact_person})` : ""}
                  {" • "}Remaining:{" "}
                  <span className="font-semibold text-foreground">
                    {formatCurrency(
                      Number(paymentModalLender.current_outstanding_balance || 0) +
                        (editingPayment ? Number(editingPayment.amount) : 0)
                    )}
                  </span>
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={paymentForm.handleSubmit((vals) => savePaymentMutation.mutate(vals))}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label>Payment Date</Label>
              <Input type="date" {...paymentForm.register("payment_date")} />
              {paymentForm.formState.errors.payment_date && (
                <p className="text-xs text-destructive">
                  {paymentForm.formState.errors.payment_date.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Paid Amount (₹)</Label>
              <Input type="number" step="0.01" placeholder="0.00" {...paymentForm.register("amount")} />
              {paymentForm.formState.errors.amount && (
                <p className="text-xs text-destructive">
                  {paymentForm.formState.errors.amount.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Payment Mode</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => paymentForm.setValue("payment_mode", "cash")}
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
                  onClick={() => paymentForm.setValue("payment_mode", "upi")}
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
              <Label>Notes (Optional)</Label>
              <Textarea rows={2} placeholder="Bill ref or remarks..." {...paymentForm.register("notes")} />
            </div>

            <div className="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
              Automatically updates <strong className="text-foreground">Company Accounts → Expenses</strong> with the company name, paid amount, and date.
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setPayCompany(null);
                  setEditingPayment(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savePaymentMutation.isPending}>
                {savePaymentMutation.isPending
                  ? "Saving..."
                  : editingPayment
                  ? "Update Payment"
                  : "Save Payment"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Payment History Dialog */}
      <Dialog
        open={Boolean(historyCompany)}
        onOpenChange={(open) => !open && setHistoryCompanyId(null)}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{historyCompany?.company_name} — Payment History</DialogTitle>
            <DialogDescription>
              Owner: {historyCompany?.contact_person || "—"} • Need to Pay:{" "}
              {formatCurrency(Number(historyCompany?.opening_outstanding_balance || 0))} • Paid:{" "}
              {formatCurrency(historyCompany ? paidByLender.get(historyCompany.id) || 0 : 0)} •
              Remaining:{" "}
              {formatCurrency(Number(historyCompany?.current_outstanding_balance || 0))}
            </DialogDescription>
          </DialogHeader>

          <div className="flex justify-end">
            {historyCompany && Number(historyCompany.current_outstanding_balance) > 0 && (
              <Button
                size="sm"
                onClick={() => openEnterPayment(historyCompany)}
              >
                <Plus className="h-4 w-4" />
                Enter Payment
              </Button>
            )}
          </div>

          {historyPayments.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              No payments entered for this company yet.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead className="text-right">Paid Amount</TableHead>
                  <TableHead className="text-right">Edit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {historyPayments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="whitespace-nowrap">{formatDate(p.payment_date)}</TableCell>
                    <TableCell>
                      <Badge variant={p.payment_method === "cash" ? "secondary" : "info"}>
                        {p.payment_method === "cash" ? "Cash" : "UPI"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {p.notes || "—"}
                    </TableCell>
                    <TableCell className="text-right font-semibold text-emerald-500">
                      {formatCurrency(Number(p.amount))}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => openEditPayment(p)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
