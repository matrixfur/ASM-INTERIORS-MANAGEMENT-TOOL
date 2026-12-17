import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { format } from "date-fns";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  History,
  IndianRupee,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
  Smartphone,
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
  deleteBusinessPayment,
  deleteBusinessPurchase,
  listLenderLedger,
  listLenders,
  recordBusinessPurchase,
  recordLenderPayment,
  updateBusinessPurchase,
  updateLenderCompany,
  updateLenderPayment,
} from "@/services/lenderService";
import { useAuthStore } from "@/stores/authStore";
import type { Lender, Loan, LoanPayment } from "@/types/database";

const businessSchema = z.object({
  company_name: z.string().min(2, "Business / company name is required"),
  owner_name: z.string().min(2, "Owner name is required"),
  total_to_pay: z.coerce.number().min(0, "Opening balance must be 0 or greater"),
  phone: z.string().optional(),
  notes: z.string().optional(),
});

const purchaseSchema = z.object({
  purchase_date: z.string().min(1, "Purchase date is required"),
  amount: z.coerce.number().positive("Purchase amount must be greater than 0"),
  notes: z.string().min(2, "Enter purchase details (e.g. Plywood / Hardware)"),
});

const paymentSchema = z.object({
  payment_date: z.string().min(1, "Date is required"),
  amount: z.coerce.number().positive("Paid amount must be greater than 0"),
  payment_mode: z.enum(["cash", "upi"]),
  notes: z.string().optional(),
});

type BusinessForm = z.infer<typeof businessSchema>;
type PurchaseForm = z.infer<typeof purchaseSchema>;
type PaymentForm = z.infer<typeof paymentSchema>;

type HistoryItem =
  | {
      kind: "purchase";
      id: string;
      date: string;
      amount: number;
      mode: string;
      details: string;
      created_at: string;
      raw: Loan;
    }
  | {
      kind: "payment";
      id: string;
      date: string;
      amount: number;
      mode: "cash" | "upi";
      details: string;
      created_at: string;
      raw: LoanPayment;
    };

export function LendersPage() {
  const queryClient = useQueryClient();
  const profile = useAuthStore((s) => s.profile);

  const [search, setSearch] = useState("");
  const [businessDialogOpen, setBusinessDialogOpen] = useState(false);
  const [editingBusiness, setEditingBusiness] = useState<Lender | null>(null);

  const [purchaseBusiness, setPurchaseBusiness] = useState<Lender | null>(null);
  const [editingPurchase, setEditingPurchase] = useState<Loan | null>(null);

  const [payBusiness, setPayBusiness] = useState<Lender | null>(null);
  const [editingPayment, setEditingPayment] = useState<LoanPayment | null>(null);

  const [historyBusinessId, setHistoryBusinessId] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<"all" | "purchase" | "payment">("all");
  const [deleteTarget, setDeleteTarget] = useState<HistoryItem | null>(null);

  const { data: businesses = [], isLoading } = useQuery({
    queryKey: ["lenders"],
    queryFn: listLenders,
  });

  const { data: ledger } = useQuery({
    queryKey: ["lender-ledger"],
    queryFn: () => listLenderLedger(),
  });

  const businessForm = useForm<BusinessForm>({
    resolver: zodResolver(businessSchema),
    defaultValues: {
      company_name: "",
      owner_name: "",
      total_to_pay: 0,
      phone: "",
      notes: "",
    },
  });

  const purchaseForm = useForm<PurchaseForm>({
    resolver: zodResolver(purchaseSchema),
    defaultValues: {
      purchase_date: format(new Date(), "yyyy-MM-dd"),
      amount: 0,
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

  const saveBusinessMutation = useMutation({
    mutationFn: async (vals: BusinessForm) => {
      if (editingBusiness) {
        return updateLenderCompany({
          lender_id: editingBusiness.id,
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
      toast.success(editingBusiness ? "Business updated." : "Business added.");
      invalidateAll();
      setBusinessDialogOpen(false);
      setEditingBusiness(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to save business"),
  });

  const savePurchaseMutation = useMutation({
    mutationFn: async (vals: PurchaseForm) => {
      if (editingPurchase) {
        return updateBusinessPurchase({
          loan_id: editingPurchase.id,
          purchase_date: vals.purchase_date,
          amount: vals.amount,
          notes: vals.notes,
        });
      }
      if (!purchaseBusiness) throw new Error("No business selected");
      return recordBusinessPurchase({
        business_id: purchaseBusiness.id,
        purchase_date: vals.purchase_date,
        amount: vals.amount,
        notes: vals.notes,
      });
    },
    onSuccess: () => {
      toast.success(editingPurchase ? "Purchase updated." : "Purchase recorded under business.");
      invalidateAll();
      setPurchaseBusiness(null);
      setEditingPurchase(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to save purchase"),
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
      if (!payBusiness) throw new Error("No business selected");
      return recordLenderPayment({
        lender_id: payBusiness.id,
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
      setPayBusiness(null);
      setEditingPayment(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Payment failed"),
  });

  const deleteHistoryMutation = useMutation({
    mutationFn: async () => {
      if (!deleteTarget) return;
      if (deleteTarget.kind === "purchase") {
        await deleteBusinessPurchase(deleteTarget.id);
      } else {
        await deleteBusinessPayment(deleteTarget.id);
      }
    },
    onSuccess: () => {
      toast.success(
        deleteTarget?.kind === "purchase"
          ? "Purchase removed and balance updated."
          : "Payment deleted and synced balances restored."
      );
      invalidateAll();
      setDeleteTarget(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to delete entry"),
  });

  const purchases = ledger?.loans ?? [];
  const payments = ledger?.payments ?? [];

  const purchasedByBiz = useMemo(() => {
    const map = new Map<string, number>();
    for (const loan of purchases) {
      map.set(loan.lender_id, (map.get(loan.lender_id) || 0) + Number(loan.principal_amount || 0));
    }
    return map;
  }, [purchases]);

  const paidByBiz = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of payments) {
      if (p.payment_type === "principal") {
        map.set(p.lender_id, (map.get(p.lender_id) || 0) + Number(p.amount || 0));
      }
    }
    return map;
  }, [payments]);

  const totalPurchasesAndOpening = businesses.reduce(
    (sum, b) => sum + Number(b.opening_outstanding_balance || 0) + (purchasedByBiz.get(b.id) || 0),
    0
  );
  const totalPaid = Array.from(paidByBiz.values()).reduce((sum, v) => sum + v, 0);
  const totalRemaining = businesses.reduce(
    (sum, b) => sum + Number(b.current_outstanding_balance || 0),
    0
  );

  const filteredBusinesses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return businesses;
    return businesses.filter(
      (b) =>
        b.company_name.toLowerCase().includes(q) ||
        (b.contact_person || "").toLowerCase().includes(q) ||
        (b.phone || "").toLowerCase().includes(q)
    );
  }, [businesses, search]);

  const historyBusiness = businesses.find((b) => b.id === historyBusinessId) || null;

  const historyItems: HistoryItem[] = useMemo(() => {
    if (!historyBusiness) return [];
    const purchaseRows: HistoryItem[] = purchases
      .filter((loan) => loan.lender_id === historyBusiness.id)
      .map((loan) => ({
        kind: "purchase",
        id: loan.id,
        date: loan.disbursement_date,
        amount: Number(loan.principal_amount),
        mode: "Credit Bill",
        details: loan.notes || "Material / Credit Purchase",
        created_at: loan.created_at,
        raw: loan,
      }));

    const paymentRows: HistoryItem[] = payments
      .filter((p) => p.lender_id === historyBusiness.id)
      .map((p) => ({
        kind: "payment",
        id: p.id,
        date: p.payment_date,
        amount: Number(p.amount),
        mode: p.payment_method === "cash" ? "cash" : "upi",
        details: p.notes || "Payment paid",
        created_at: p.created_at,
        raw: p,
      }));

    return [...purchaseRows, ...paymentRows]
      .filter((item) => historyFilter === "all" || item.kind === historyFilter)
      .sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        return a.created_at < b.created_at ? 1 : -1;
      });
  }, [historyBusiness, purchases, payments, historyFilter]);

  const openAddBusiness = () => {
    setEditingBusiness(null);
    businessForm.reset({
      company_name: "",
      owner_name: "",
      total_to_pay: 0,
      phone: "",
      notes: "",
    });
    setBusinessDialogOpen(true);
  };

  const openEditBusiness = (biz: Lender) => {
    setEditingBusiness(biz);
    businessForm.reset({
      company_name: biz.company_name,
      owner_name: biz.contact_person || "",
      total_to_pay: Number(biz.opening_outstanding_balance || 0),
      phone: biz.phone || "",
      notes: biz.notes || "",
    });
    setBusinessDialogOpen(true);
  };

  const openAddPurchase = (biz: Lender) => {
    setEditingPurchase(null);
    setPurchaseBusiness(biz);
    purchaseForm.reset({
      purchase_date: format(new Date(), "yyyy-MM-dd"),
      amount: 0,
      notes: "",
    });
  };

  const openEditPurchase = (loan: Loan) => {
    setPurchaseBusiness(null);
    setEditingPurchase(loan);
    purchaseForm.reset({
      purchase_date: loan.disbursement_date,
      amount: Number(loan.principal_amount),
      notes: loan.notes || "",
    });
  };

  const openEnterPayment = (biz: Lender) => {
    setEditingPayment(null);
    setPayBusiness(biz);
    paymentForm.reset({
      payment_date: format(new Date(), "yyyy-MM-dd"),
      amount: Number(biz.current_outstanding_balance || 0),
      payment_mode: "upi",
      notes: "",
    });
  };

  const openEditPayment = (payment: LoanPayment) => {
    setPayBusiness(null);
    setEditingPayment(payment);
    paymentForm.reset({
      payment_date: payment.payment_date,
      amount: Number(payment.amount),
      payment_mode: payment.payment_method === "cash" ? "cash" : "upi",
      notes: payment.notes || "",
    });
  };

  const paymentModalBusiness =
    payBusiness ||
    (editingPayment ? businesses.find((b) => b.id === editingPayment.lender_id) || null : null);

  const purchaseModalBusiness =
    purchaseBusiness ||
    (editingPurchase ? businesses.find((b) => b.id === editingPurchase.lender_id) || null : null);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Businesses & Supplier Ledger</h1>
          <p className="text-xs text-muted-foreground">
            Track vendor & partner businesses, purchases done, payments paid (auto-synced to Accounts → Expenses), and full history.
          </p>
        </div>
        <Button onClick={openAddBusiness}>
          <Plus className="h-4 w-4" />
          Add Business
        </Button>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Purchases + Opening</CardDescription>
            <CardTitle className="text-2xl">{formatCurrency(totalPurchasesAndOpening)}</CardTitle>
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
            <CardDescription>Total Balance to Pay</CardDescription>
            <CardTitle className="text-2xl text-rose-500">{formatCurrency(totalRemaining)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Businesses Table */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Registered Businesses</CardTitle>
            <CardDescription>
              {filteredBusinesses.length} business{filteredBusinesses.length === 1 ? "" : "es"}
            </CardDescription>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search business or owner..."
              className="pl-9"
            />
          </div>
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              Loading businesses...
            </div>
          ) : filteredBusinesses.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="No businesses added yet"
              description="Click Add Business to track purchases done, payments paid, and complete ledger history."
              action={
                <Button onClick={openAddBusiness}>
                  <Plus className="h-4 w-4" />
                  Add Business
                </Button>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Business Name</TableHead>
                  <TableHead>Owner Name</TableHead>
                  <TableHead className="text-right">Opening + Purchases</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Balance To Pay</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredBusinesses.map((biz) => {
                  const totalPurchases = purchasedByBiz.get(biz.id) || 0;
                  const opening = Number(biz.opening_outstanding_balance || 0);
                  const paid = paidByBiz.get(biz.id) || 0;
                  const remaining = Number(biz.current_outstanding_balance || 0);
                  const settled = remaining <= 0 && opening + totalPurchases > 0;
                  return (
                    <TableRow key={biz.id}>
                      <TableCell>
                        <p className="font-semibold">{biz.company_name}</p>
                        {biz.phone && (
                          <p className="text-xs text-muted-foreground">{biz.phone}</p>
                        )}
                      </TableCell>
                      <TableCell>{biz.contact_person || "—"}</TableCell>
                      <TableCell className="text-right">
                        <p className="font-medium">{formatCurrency(opening + totalPurchases)}</p>
                        {totalPurchases > 0 && (
                          <p className="text-[11px] text-muted-foreground">
                            Purchases: {formatCurrency(totalPurchases)}
                          </p>
                        )}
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
                            variant="outline"
                            onClick={() => openAddPurchase(biz)}
                          >
                            <ShoppingBag className="h-3.5 w-3.5" />
                            Purchase
                          </Button>
                          <Button
                            size="sm"
                            disabled={remaining <= 0}
                            onClick={() => openEnterPayment(biz)}
                          >
                            <IndianRupee className="h-3.5 w-3.5" />
                            Pay
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setHistoryFilter("all");
                              setHistoryBusinessId(biz.id);
                            }}
                          >
                            <History className="h-3.5 w-3.5" />
                            History
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => openEditBusiness(biz)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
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

      {/* Add / Edit Business Dialog */}
      <Dialog
        open={businessDialogOpen}
        onOpenChange={(open) => {
          setBusinessDialogOpen(open);
          if (!open) setEditingBusiness(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingBusiness ? "Edit Business" : "Add Business"}</DialogTitle>
            <DialogDescription>
              Enter the Business Name, Owner Name, and Opening Balance (if any).
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={businessForm.handleSubmit((vals) => saveBusinessMutation.mutate(vals))}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label>Business / Company Name</Label>
              <Input placeholder="e.g. Sri Lakshmi Timbers" {...businessForm.register("company_name")} />
              {businessForm.formState.errors.company_name && (
                <p className="text-xs text-destructive">
                  {businessForm.formState.errors.company_name.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Owner Name</Label>
              <Input placeholder="e.g. Rajesh Kumar" {...businessForm.register("owner_name")} />
              {businessForm.formState.errors.owner_name && (
                <p className="text-xs text-destructive">
                  {businessForm.formState.errors.owner_name.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Opening Balance / Payment Needed (₹)</Label>
              <Input
                type="number"
                step="0.01"
                placeholder="0.00"
                {...businessForm.register("total_to_pay")}
              />
              {businessForm.formState.errors.total_to_pay && (
                <p className="text-xs text-destructive">
                  {businessForm.formState.errors.total_to_pay.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Phone (Optional)</Label>
              <Input placeholder="+91 98765 43210" {...businessForm.register("phone")} />
            </div>

            <div className="space-y-1.5">
              <Label>Notes (Optional)</Label>
              <Textarea rows={2} placeholder="Materials supplied or terms..." {...businessForm.register("notes")} />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setBusinessDialogOpen(false);
                  setEditingBusiness(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saveBusinessMutation.isPending}>
                {saveBusinessMutation.isPending
                  ? "Saving..."
                  : editingBusiness
                  ? "Save Changes"
                  : "Add Business"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add / Edit Purchase Dialog */}
      <Dialog
        open={Boolean(purchaseBusiness || editingPurchase)}
        onOpenChange={(open) => {
          if (!open) {
            setPurchaseBusiness(null);
            setEditingPurchase(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingPurchase ? "Edit Purchase" : "Record Purchase"}</DialogTitle>
            <DialogDescription>
              {purchaseModalBusiness
                ? `${purchaseModalBusiness.company_name} • Adds to balance you need to pay.`
                : null}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={purchaseForm.handleSubmit((vals) => savePurchaseMutation.mutate(vals))}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label>Purchase Date</Label>
              <Input type="date" {...purchaseForm.register("purchase_date")} />
              {purchaseForm.formState.errors.purchase_date && (
                <p className="text-xs text-destructive">
                  {purchaseForm.formState.errors.purchase_date.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Purchase Amount (₹)</Label>
              <Input type="number" step="0.01" placeholder="0.00" {...purchaseForm.register("amount")} />
              {purchaseForm.formState.errors.amount && (
                <p className="text-xs text-destructive">
                  {purchaseForm.formState.errors.amount.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Items / Bill Details</Label>
              <Textarea
                rows={2}
                placeholder="e.g. 20 sheets BWP Plywood & laminates (Bill #412)"
                {...purchaseForm.register("notes")}
              />
              {purchaseForm.formState.errors.notes && (
                <p className="text-xs text-destructive">
                  {purchaseForm.formState.errors.notes.message}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setPurchaseBusiness(null);
                  setEditingPurchase(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savePurchaseMutation.isPending}>
                {savePurchaseMutation.isPending
                  ? "Saving..."
                  : editingPurchase
                  ? "Update Purchase"
                  : "Save Purchase"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Enter / Edit Payment Dialog */}
      <Dialog
        open={Boolean(payBusiness || editingPayment)}
        onOpenChange={(open) => {
          if (!open) {
            setPayBusiness(null);
            setEditingPayment(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingPayment ? "Edit Payment" : "Enter Payment"}</DialogTitle>
            <DialogDescription>
              {paymentModalBusiness ? (
                <>
                  {paymentModalBusiness.company_name}
                  {paymentModalBusiness.contact_person ? ` (${paymentModalBusiness.contact_person})` : ""}
                  {" • "}Max payable:{" "}
                  <span className="font-semibold text-foreground">
                    {formatCurrency(
                      Number(paymentModalBusiness.current_outstanding_balance || 0) +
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
              Automatically updates <strong className="text-foreground">Company Accounts → Expenses</strong> with this business name, paid amount, and date.
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setPayBusiness(null);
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

      {/* Complete Transaction History Dialog (Purchases + Payments Paid) */}
      <Dialog
        open={Boolean(historyBusiness)}
        onOpenChange={(open) => !open && setHistoryBusinessId(null)}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{historyBusiness?.company_name} — Entire Transaction History</DialogTitle>
            <DialogDescription>
              Owner: {historyBusiness?.contact_person || "—"} • Opening:{" "}
              {formatCurrency(Number(historyBusiness?.opening_outstanding_balance || 0))} •
              Purchases:{" "}
              {formatCurrency(historyBusiness ? purchasedByBiz.get(historyBusiness.id) || 0 : 0)} •
              Paid: {formatCurrency(historyBusiness ? paidByBiz.get(historyBusiness.id) || 0 : 0)} •
              Balance To Pay:{" "}
              {formatCurrency(Number(historyBusiness?.current_outstanding_balance || 0))}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex rounded-lg border border-border bg-muted/40 p-1">
              {(
                [
                  { id: "all", label: "All Transactions" },
                  { id: "purchase", label: "Purchases Done" },
                  { id: "payment", label: "Payments Paid" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHistoryFilter(tab.id)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    historyFilter === tab.id
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {historyBusiness && (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => openAddPurchase(historyBusiness)}>
                  <ShoppingBag className="h-3.5 w-3.5" />
                  Add Purchase
                </Button>
                {Number(historyBusiness.current_outstanding_balance) > 0 && (
                  <Button size="sm" onClick={() => openEnterPayment(historyBusiness)}>
                    <Plus className="h-4 w-4" />
                    Enter Payment
                  </Button>
                )}
              </div>
            )}
          </div>

          {historyItems.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              No purchases or payments recorded for this business yet.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {historyItems.map((item) => (
                  <TableRow key={`${item.kind}-${item.id}`}>
                    <TableCell className="whitespace-nowrap">{formatDate(item.date)}</TableCell>
                    <TableCell>
                      {item.kind === "purchase" ? (
                        <Badge variant="warning" className="gap-1">
                          <ArrowUpRight className="h-3 w-3" />
                          Purchase
                        </Badge>
                      ) : (
                        <Badge variant="success" className="gap-1">
                          <ArrowDownLeft className="h-3 w-3" />
                          Payment Paid
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[260px] text-xs">{item.details}</TableCell>
                    <TableCell>
                      <Badge variant={item.mode === "cash" ? "secondary" : item.mode === "upi" ? "info" : "outline"}>
                        {item.mode === "cash" ? "Cash" : item.mode === "upi" ? "UPI" : item.mode}
                      </Badge>
                    </TableCell>
                    <TableCell
                      className={`text-right font-semibold ${
                        item.kind === "purchase" ? "text-amber-500" : "text-emerald-500"
                      }`}
                    >
                      {item.kind === "purchase" ? "+" : "-"}
                      {formatCurrency(item.amount)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            item.kind === "purchase"
                              ? openEditPurchase(item.raw)
                              : openEditPayment(item.raw)
                          }
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeleteTarget(item)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Purchase / Payment Confirmation */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Delete {deleteTarget?.kind === "purchase" ? "Purchase" : "Payment"} Entry
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this {deleteTarget?.kind} of{" "}
              {formatCurrency(deleteTarget?.amount || 0)} ({deleteTarget?.details})?
              {deleteTarget?.kind === "payment"
                ? " Your Cash/UPI balance, linked Accounts Expense, and business balance to pay will be restored."
                : " The business balance to pay will be adjusted accordingly."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteHistoryMutation.isPending}
              onClick={() => deleteHistoryMutation.mutate()}
            >
              {deleteHistoryMutation.isPending ? "Deleting..." : "Confirm Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
