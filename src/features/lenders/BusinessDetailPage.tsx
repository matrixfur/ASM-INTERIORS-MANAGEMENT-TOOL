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
  Building2,
  Calculator,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  IndianRupee,
  Pencil,
  Phone,
  Search,
  ShoppingBag,
  Smartphone,
  Trash2,
  User,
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
import { exportToExcel, exportToPdf } from "@/services/exportService";
import {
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
import type { Loan, LoanPayment } from "@/types/database";

const businessSchema = z.object({
  company_name: z.string().min(2, "Business / company name is required"),
  owner_name: z.string().min(2, "Owner name is required"),
  total_to_pay: z.coerce.number().min(0, "Opening balance must be 0 or greater"),
  phone: z.string().optional(),
  notes: z.string().optional(),
});

const UNIT_OPTIONS = [
  "Nos",
  "Pcs",
  "Sq.Ft",
  "Sheets",
  "Meters",
  "Feet",
  "Boxes",
  "Kg",
  "Liters",
  "Sets",
];

const purchaseSchema = z.object({
  product_name: z.string().min(2, "Product name is required"),
  quantity: z.coerce.number().positive("Quantity must be greater than 0"),
  unit: z.string().min(1, "Unit is required"),
  rate_per_unit: z.coerce.number().min(0, "Rate must be 0 or greater"),
  purchase_date: z.string().min(1, "Purchase date is required"),
  amount: z.coerce.number().positive("Total amount must be greater than 0"),
  notes: z.string().optional(),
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

type LedgerEntry =
  | {
      kind: "purchase";
      id: string;
      date: string;
      amount: number;
      mode: string;
      details: string;
      subDetails?: string;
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

export function BusinessDetailPage() {
  const { businessId } = useParams<{ businessId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [txFilter, setTxFilter] = useState<"all" | "purchase" | "payment">("all");
  const [search, setSearch] = useState("");

  const [editBusinessOpen, setEditBusinessOpen] = useState(false);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<Loan | null>(null);
  const [gstRate, setGstRate] = useState<number>(0);

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<LoanPayment | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<LedgerEntry | null>(null);

  const { data: businesses = [], isLoading: loadingBusinesses } = useQuery({
    queryKey: ["lenders"],
    queryFn: listLenders,
  });

  const business = businesses.find((b) => b.id === businessId) || null;

  const { data: ledger, isLoading: loadingLedger } = useQuery({
    queryKey: ["lender-ledger", businessId],
    queryFn: () => listLenderLedger(businessId),
    enabled: Boolean(businessId),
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
      product_name: "",
      quantity: 1,
      unit: "Nos",
      rate_per_unit: 0,
      purchase_date: format(new Date(), "yyyy-MM-dd"),
      amount: 0,
      notes: "",
    },
  });

  const watchedQty = Number(purchaseForm.watch("quantity") || 0);
  const watchedRate = Number(purchaseForm.watch("rate_per_unit") || 0);
  const watchedPurchaseAmount = Number(purchaseForm.watch("amount") || 0);
  const itemSubtotal = Math.round(watchedQty * watchedRate * 100) / 100;
  const itemGstAmount = Math.round(itemSubtotal * (gstRate / 100) * 100) / 100;
  const calculatedTotalWithGst = Math.round((itemSubtotal + itemGstAmount) * 100) / 100;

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

  const updateBusinessMutation = useMutation({
    mutationFn: (vals: BusinessForm) =>
      updateLenderCompany({
        lender_id: business!.id,
        company_name: vals.company_name,
        owner_name: vals.owner_name,
        total_to_pay: vals.total_to_pay,
        phone: vals.phone,
        notes: vals.notes,
      }),
    onSuccess: () => {
      toast.success("Business details updated.");
      invalidateAll();
      setEditBusinessOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to update business"),
  });

  const savePurchaseMutation = useMutation({
    mutationFn: async (vals: PurchaseForm) => {
      if (editingPurchase) {
        return updateBusinessPurchase({
          loan_id: editingPurchase.id,
          purchase_date: vals.purchase_date,
          amount: vals.amount,
          product_name: vals.product_name,
          quantity: vals.quantity,
          unit: vals.unit,
          rate_per_unit: vals.rate_per_unit,
          notes: vals.notes,
        });
      }
      return recordBusinessPurchase({
        business_id: business!.id,
        purchase_date: vals.purchase_date,
        amount: vals.amount,
        product_name: vals.product_name,
        quantity: vals.quantity,
        unit: vals.unit,
        rate_per_unit: vals.rate_per_unit,
        notes: vals.notes,
      });
    },
    onSuccess: () => {
      toast.success(editingPurchase ? "Purchase updated." : "Purchase added to business ledger.");
      invalidateAll();
      setPurchaseOpen(false);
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
      return recordLenderPayment({
        lender_id: business!.id,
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
          : "Payment saved & automatically posted to Accounts → Expenses."
      );
      invalidateAll();
      setPaymentOpen(false);
      setEditingPayment(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Payment failed"),
  });

  const deleteMutation = useMutation({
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
          ? "Purchase deleted and balance updated."
          : "Payment deleted and Accounts Expense synced."
      );
      invalidateAll();
      setDeleteTarget(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to delete entry"),
  });

  const purchases = ledger?.loans ?? [];
  const payments = ledger?.payments ?? [];

  const totalPurchases = purchases.reduce(
    (sum, loan) => sum + Number(loan.principal_amount || 0),
    0
  );
  const totalPaid = payments
    .filter((p) => p.payment_type === "principal")
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const openingBalance = Number(business?.opening_outstanding_balance || 0);
  const remainingBalance = Number(business?.current_outstanding_balance || 0);

  const ledgerEntries: LedgerEntry[] = useMemo(() => {
    const q = search.trim().toLowerCase();
    const pRows: LedgerEntry[] = purchases.map((loan) => {
      const qtyLine =
        loan.quantity && loan.unit
          ? `${Number(loan.quantity)} ${loan.unit}${
              loan.rate_per_unit ? ` × ${formatCurrency(Number(loan.rate_per_unit))}/${loan.unit}` : ""
            }`
          : "";
      const noteLine = loan.product_name && loan.notes ? loan.notes : "";
      const subDetails = [qtyLine, noteLine].filter(Boolean).join(" • ");

      return {
        kind: "purchase",
        id: loan.id,
        date: loan.disbursement_date,
        amount: Number(loan.principal_amount),
        mode: "Credit Bill",
        details: loan.product_name || loan.notes || "Purchase",
        subDetails: subDetails || undefined,
        created_at: loan.created_at,
        raw: loan,
      };
    });

    const payRows: LedgerEntry[] = payments.map((p) => ({
      kind: "payment",
      id: p.id,
      date: p.payment_date,
      amount: Number(p.amount),
      mode: p.payment_method === "cash" ? "cash" : "upi",
      details: p.notes || "Payment Paid",
      created_at: p.created_at,
      raw: p,
    }));

    return [...pRows, ...payRows]
      .filter((item) => {
        if (txFilter !== "all" && item.kind !== txFilter) return false;
        if (!q) return true;
        return (
          item.details.toLowerCase().includes(q) ||
          item.date.includes(q) ||
          item.mode.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        return a.created_at < b.created_at ? 1 : -1;
      });
  }, [purchases, payments, txFilter, search]);

  const openEditBusiness = () => {
    if (!business) return;
    businessForm.reset({
      company_name: business.company_name,
      owner_name: business.contact_person || "",
      total_to_pay: Number(business.opening_outstanding_balance || 0),
      phone: business.phone || "",
      notes: business.notes || "",
    });
    setEditBusinessOpen(true);
  };

  const openNewPurchase = () => {
    setEditingPurchase(null);
    setGstRate(0);
    purchaseForm.reset({
      product_name: "",
      quantity: 1,
      unit: "Nos",
      rate_per_unit: 0,
      purchase_date: format(new Date(), "yyyy-MM-dd"),
      amount: 0,
      notes: "",
    });
    setPurchaseOpen(true);
  };

  const openEditPurchase = (loan: Loan) => {
    setEditingPurchase(loan);
    setGstRate(0);
    purchaseForm.reset({
      product_name: loan.product_name || loan.notes || "",
      quantity: Number(loan.quantity || 1),
      unit: loan.unit || "Nos",
      rate_per_unit: Number(loan.rate_per_unit ?? loan.principal_amount ?? 0),
      purchase_date: loan.disbursement_date,
      amount: Number(loan.principal_amount),
      notes: loan.product_name ? loan.notes || "" : "",
    });
    setPurchaseOpen(true);
  };

  const openNewPayment = () => {
    setEditingPayment(null);
    paymentForm.reset({
      payment_date: format(new Date(), "yyyy-MM-dd"),
      amount: remainingBalance,
      payment_mode: "upi",
      notes: "",
    });
    setPaymentOpen(true);
  };

  const openEditPayment = (payment: LoanPayment) => {
    setEditingPayment(payment);
    paymentForm.reset({
      payment_date: payment.payment_date,
      amount: Number(payment.amount),
      payment_mode: payment.payment_method === "cash" ? "cash" : "upi",
      notes: payment.notes || "",
    });
    setPaymentOpen(true);
  };

  if (loadingBusinesses) {
    return <div className="py-16 text-center text-sm text-muted-foreground">Loading business...</div>;
  }

  if (!business) {
    return (
      <div className="space-y-4">
        <Button variant="outline" size="sm" onClick={() => navigate("/owner/businesses")}>
          <ArrowLeft className="h-4 w-4" />
          Back to All Businesses
        </Button>
        <EmptyState
          icon={Building2}
          title="Business not found"
          description="This business may have been removed or the URL is invalid."
          action={
            <Button onClick={() => navigate("/owner/businesses")}>Go to Businesses</Button>
          }
        />
      </div>
    );
  }

  const settled = remainingBalance <= 0 && openingBalance + totalPurchases > 0;

  return (
    <div className="space-y-6">
      {/* Top Back + Switcher + Primary Actions */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate("/owner/businesses")}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Businesses
            </Button>

            {businesses.length > 1 && (
              <select
                value={business.id}
                onChange={(e) => navigate(`/owner/businesses/${e.target.value}`)}
                className="h-8 rounded-md border border-input bg-background px-2.5 text-xs font-medium"
                aria-label="Switch Business"
              >
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    Switch: {b.company_name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <h1 className="font-display text-2xl font-bold">{business.company_name}</h1>
            {settled && (
              <Badge variant="success" className="gap-1">
                <CheckCircle2 className="h-3 w-3" />
                Paid Full
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <User className="h-3.5 w-3.5" />
              Owner: <strong className="text-foreground">{business.contact_person || "—"}</strong>
            </span>
            {business.phone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="h-3.5 w-3.5" />
                {business.phone}
              </span>
            )}
            {business.notes && <span>• {business.notes}</span>}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={openEditBusiness}>
            <Pencil className="h-3.5 w-3.5" />
            Edit Business
          </Button>
          <Button variant="outline" size="sm" onClick={openNewPurchase}>
            <ShoppingBag className="h-4 w-4" />
            Add Purchase
          </Button>
          <Button size="sm" disabled={remainingBalance <= 0} onClick={openNewPayment}>
            <IndianRupee className="h-4 w-4" />
            Enter Payment
          </Button>
        </div>
      </div>

      {/* 4 Business KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Opening Balance</CardDescription>
            <CardTitle className="text-2xl">{formatCurrency(openingBalance)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Purchases Done</CardDescription>
            <CardTitle className="text-2xl text-amber-500">
              {formatCurrency(totalPurchases)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Payments Paid</CardDescription>
            <CardTitle className="text-2xl text-emerald-500">
              {formatCurrency(totalPaid)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Balance To Pay</CardDescription>
            <CardTitle className={`text-2xl ${remainingBalance > 0 ? "text-rose-500" : "text-emerald-500"}`}>
              {formatCurrency(remainingBalance)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Complete Transaction History for this Business */}
      <Card>
        <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle className="text-base">
              {business.company_name} — Transaction History
            </CardTitle>
            <CardDescription>
              Every purchase made and every payment paid to {business.company_name}.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-border bg-muted/40 p-1">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "purchase", label: "Purchases" },
                  { id: "payment", label: "Payments Paid" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTxFilter(tab.id)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    txFilter === tab.id
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-48">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search bills/notes..."
                className="h-9 pl-9"
              />
            </div>

            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                exportToExcel(
                  business.company_name,
                  `${business.company_name.replace(/\s+/g, "_")}_Ledger`,
                  [
                    { header: "Date", accessor: (r) => r.date },
                    {
                      header: "Type",
                      accessor: (r) => (r.kind === "purchase" ? "Purchase" : "Payment Paid"),
                    },
                    { header: "Details", accessor: (r) => r.details },
                    {
                      header: "Mode",
                      accessor: (r) =>
                        r.mode === "cash" ? "Cash" : r.mode === "upi" ? "UPI" : r.mode,
                    },
                    { header: "Amount", accessor: (r) => r.amount },
                  ],
                  ledgerEntries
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
                  `${business.company_name} Statement`,
                  `Owner: ${business.contact_person || "—"}`,
                  `${business.company_name.replace(/\s+/g, "_")}_Statement`,
                  [
                    { header: "Date", accessor: (r) => r.date },
                    {
                      header: "Type",
                      accessor: (r) => (r.kind === "purchase" ? "Purchase" : "Payment Paid"),
                    },
                    { header: "Details", accessor: (r) => r.details },
                    {
                      header: "Mode",
                      accessor: (r) =>
                        r.mode === "cash" ? "Cash" : r.mode === "upi" ? "UPI" : r.mode,
                    },
                    { header: "Amount", accessor: (r) => formatCurrency(r.amount) },
                  ],
                  ledgerEntries,
                  [
                    { label: "Opening", value: formatCurrency(openingBalance) },
                    { label: "Purchases", value: formatCurrency(totalPurchases) },
                    { label: "Paid", value: formatCurrency(totalPaid) },
                    { label: "Balance To Pay", value: formatCurrency(remainingBalance) },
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
          {loadingLedger ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              Loading {business.company_name} transactions...
            </div>
          ) : ledgerEntries.length === 0 ? (
            <EmptyState
              icon={ShoppingBag}
              title={`No transactions yet for ${business.company_name}`}
              description="Record a Purchase done or Enter a Payment paid to see full ledger history here."
              action={
                <div className="flex gap-2">
                  <Button variant="outline" onClick={openNewPurchase}>
                    <ShoppingBag className="h-4 w-4" />
                    Add Purchase
                  </Button>
                  {remainingBalance > 0 && (
                    <Button onClick={openNewPayment}>
                      <IndianRupee className="h-4 w-4" />
                      Enter Payment
                    </Button>
                  )}
                </div>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Details / Bill</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledgerEntries.map((item) => (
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
                    <TableCell className="max-w-[320px] text-xs">
                      <p className="font-medium">{item.details}</p>
                      {item.kind === "purchase" && item.subDetails && (
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {item.subDetails}
                        </p>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          item.mode === "cash"
                            ? "secondary"
                            : item.mode === "upi"
                            ? "info"
                            : "outline"
                        }
                      >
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
                          Edit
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
        </CardContent>
      </Card>

      {/* Edit Business Dialog */}
      <Dialog open={editBusinessOpen} onOpenChange={setEditBusinessOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Business Details</DialogTitle>
            <DialogDescription>
              Update name, owner, opening balance, phone, or notes.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={businessForm.handleSubmit((vals) => updateBusinessMutation.mutate(vals))}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label>Business / Company Name</Label>
              <Input {...businessForm.register("company_name")} />
            </div>
            <div className="space-y-1.5">
              <Label>Owner Name</Label>
              <Input {...businessForm.register("owner_name")} />
            </div>
            <div className="space-y-1.5">
              <Label>Opening Balance (₹)</Label>
              <Input type="number" step="0.01" {...businessForm.register("total_to_pay")} />
            </div>
            <div className="space-y-1.5">
              <Label>Phone (Optional)</Label>
              <Input {...businessForm.register("phone")} />
            </div>
            <div className="space-y-1.5">
              <Label>Notes (Optional)</Label>
              <Textarea rows={2} {...businessForm.register("notes")} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditBusinessOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={updateBusinessMutation.isPending}>
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add / Edit Purchase Dialog with Credit Calculator */}
      <Dialog
        open={purchaseOpen}
        onOpenChange={(open) => {
          setPurchaseOpen(open);
          if (!open) setEditingPurchase(null);
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingPurchase ? "Edit Purchase" : `Add Purchase • ${business.company_name}`}
            </DialogTitle>
            <DialogDescription>
              Enter product, quantity, unit, rate, and date. Amount and business credit balance calculate live.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={purchaseForm.handleSubmit((vals) => savePurchaseMutation.mutate(vals))}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label>1. Product Name *</Label>
              <Input
                placeholder="e.g. 8mm Toughened Mirror Sheet"
                {...purchaseForm.register("product_name")}
              />
              {purchaseForm.formState.errors.product_name && (
                <p className="text-xs text-destructive">
                  {purchaseForm.formState.errors.product_name.message}
                </p>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>2. Quantity *</Label>
                <Input
                  type="number"
                  step="0.001"
                  value={purchaseForm.watch("quantity")}
                  onChange={(e) => {
                    const q = Number(e.target.value) || 0;
                    purchaseForm.setValue("quantity", q);
                    const base = q * Number(purchaseForm.getValues("rate_per_unit") || 0);
                    purchaseForm.setValue(
                      "amount",
                      Math.round(base * (1 + gstRate / 100) * 100) / 100
                    );
                  }}
                />
                {purchaseForm.formState.errors.quantity && (
                  <p className="text-xs text-destructive">
                    {purchaseForm.formState.errors.quantity.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>3. Unit *</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  {...purchaseForm.register("unit")}
                >
                  {UNIT_OPTIONS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                {purchaseForm.formState.errors.unit && (
                  <p className="text-xs text-destructive">
                    {purchaseForm.formState.errors.unit.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>4. Rate per Unit (₹) *</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={purchaseForm.watch("rate_per_unit")}
                  onChange={(e) => {
                    const rate = Number(e.target.value) || 0;
                    purchaseForm.setValue("rate_per_unit", rate);
                    const base = Number(purchaseForm.getValues("quantity") || 0) * rate;
                    purchaseForm.setValue(
                      "amount",
                      Math.round(base * (1 + gstRate / 100) * 100) / 100
                    );
                  }}
                />
                {purchaseForm.formState.errors.rate_per_unit && (
                  <p className="text-xs text-destructive">
                    {purchaseForm.formState.errors.rate_per_unit.message}
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>5. Purchase Date *</Label>
                <Input type="date" {...purchaseForm.register("purchase_date")} />
                {purchaseForm.formState.errors.purchase_date && (
                  <p className="text-xs text-destructive">
                    {purchaseForm.formState.errors.purchase_date.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>6. Amount (₹) *</Label>
                <Input type="number" step="0.01" {...purchaseForm.register("amount")} />
                {purchaseForm.formState.errors.amount && (
                  <p className="text-xs text-destructive">
                    {purchaseForm.formState.errors.amount.message}
                  </p>
                )}
              </div>
            </div>

            {/* 7. Credit Calculator Inside Form */}
            <div className="space-y-2.5 rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
                  <Calculator className="h-4 w-4" />
                  Credit Calculator
                </span>
                <div className="flex items-center gap-1">
                  <span className="text-[11px] text-muted-foreground">GST:</span>
                  {[0, 5, 12, 18, 28].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => {
                        setGstRate(pct);
                        const base =
                          Number(purchaseForm.getValues("quantity") || 0) *
                          Number(purchaseForm.getValues("rate_per_unit") || 0);
                        purchaseForm.setValue(
                          "amount",
                          Math.round(base * (1 + pct / 100) * 100) / 100
                        );
                      }}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                        gstRate === pct
                          ? "bg-primary text-primary-foreground"
                          : "border border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-1.5 border-t border-primary/15 pt-2">
                <div className="flex justify-between text-muted-foreground">
                  <span>
                    Item Total ({watchedQty} {purchaseForm.watch("unit")} ×{" "}
                    {formatCurrency(watchedRate)})
                  </span>
                  <span className="font-medium text-foreground">
                    {formatCurrency(itemSubtotal)}
                  </span>
                </div>
                {gstRate > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>GST ({gstRate}%)</span>
                    <span className="font-medium text-foreground">
                      + {formatCurrency(itemGstAmount)}
                    </span>
                  </div>
                )}
                {gstRate > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>Calculated Bill Total</span>
                    <span className="font-semibold text-foreground">
                      {formatCurrency(calculatedTotalWithGst)}
                    </span>
                  </div>
                )}
                <div className="mt-1 flex justify-between border-t border-dashed border-primary/20 pt-1.5 text-muted-foreground">
                  <span>Current Credit Balance Due</span>
                  <span>
                    {formatCurrency(
                      Math.max(
                        0,
                        remainingBalance -
                          (editingPurchase ? Number(editingPurchase.principal_amount) : 0)
                      )
                    )}
                  </span>
                </div>
                <div className="flex justify-between text-amber-500">
                  <span>+ This Purchase Amount</span>
                  <span className="font-semibold">+ {formatCurrency(watchedPurchaseAmount)}</span>
                </div>
                <div className="flex justify-between border-t border-primary/25 pt-1.5 text-sm font-bold text-foreground">
                  <span>New Total Credit Balance</span>
                  <span className="text-rose-500">
                    {formatCurrency(
                      Math.max(
                        0,
                        remainingBalance -
                          (editingPurchase ? Number(editingPurchase.principal_amount) : 0)
                      ) + watchedPurchaseAmount
                    )}
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Bill No. / Notes (Optional)</Label>
              <Textarea
                rows={2}
                placeholder="Bill reference or site name..."
                {...purchaseForm.register("notes")}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setPurchaseOpen(false);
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
        open={paymentOpen}
        onOpenChange={(open) => {
          setPaymentOpen(open);
          if (!open) setEditingPayment(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingPayment ? "Edit Payment" : `Enter Payment • ${business.company_name}`}
            </DialogTitle>
            <DialogDescription>
              Max payable:{" "}
              {formatCurrency(
                remainingBalance + (editingPayment ? Number(editingPayment.amount) : 0)
              )}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={paymentForm.handleSubmit((vals) => savePaymentMutation.mutate(vals))}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label>Payment Date</Label>
              <Input type="date" {...paymentForm.register("payment_date")} />
            </div>
            <div className="space-y-1.5">
              <Label>Paid Amount (₹)</Label>
              <Input type="number" step="0.01" {...paymentForm.register("amount")} />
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
              <Textarea rows={2} placeholder="Receipt or bill reference..." {...paymentForm.register("notes")} />
            </div>
            <div className="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
              Automatically updates <strong className="text-foreground">Company Accounts → Expenses</strong> with {business.company_name}, amount, and date.
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setPaymentOpen(false);
                  setEditingPayment(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savePaymentMutation.isPending}>
                {editingPayment ? "Update Payment" : "Save Payment"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Entry Confirmation */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Delete {deleteTarget?.kind === "purchase" ? "Purchase" : "Payment"} Entry
            </DialogTitle>
            <DialogDescription>
              Delete this {deleteTarget?.kind} of {formatCurrency(deleteTarget?.amount || 0)} (
              {deleteTarget?.details})? Balances in {business.company_name}
              {deleteTarget?.kind === "payment" ? " and Company Accounts" : ""} will be restored.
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
