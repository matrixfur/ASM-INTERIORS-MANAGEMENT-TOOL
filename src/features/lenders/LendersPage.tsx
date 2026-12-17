import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Phone,
  Plus,
  Search,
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
import { Textarea } from "@/components/ui/textarea";
import { formatCurrency } from "@/lib/utils";
import { createLender, listLenderLedger, listLenders } from "@/services/lenderService";
import { useAuthStore } from "@/stores/authStore";

const businessSchema = z.object({
  company_name: z.string().min(2, "Business / company name is required"),
  owner_name: z.string().min(2, "Owner name is required"),
  total_to_pay: z.coerce.number().min(0, "Opening balance must be 0 or greater"),
  phone: z.string().optional(),
  notes: z.string().optional(),
});

type BusinessForm = z.infer<typeof businessSchema>;

export function LendersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const profile = useAuthStore((s) => s.profile);

  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);

  const { data: businesses = [], isLoading } = useQuery({
    queryKey: ["lenders"],
    queryFn: listLenders,
  });

  const { data: ledger } = useQuery({
    queryKey: ["lender-ledger"],
    queryFn: () => listLenderLedger(),
  });

  const form = useForm<BusinessForm>({
    resolver: zodResolver(businessSchema),
    defaultValues: {
      company_name: "",
      owner_name: "",
      total_to_pay: 0,
      phone: "",
      notes: "",
    },
  });

  const createMutation = useMutation({
    mutationFn: (vals: BusinessForm) =>
      createLender(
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
      ),
    onSuccess: (created) => {
      toast.success(`${created.company_name} added.`);
      queryClient.invalidateQueries({ queryKey: ["lenders"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      form.reset();
      setCreateOpen(false);
      navigate(`/owner/businesses/${created.id}`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to create business"),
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Businesses</h1>
          <p className="text-xs text-muted-foreground">
            Select any business (e.g. Mirror Point) to open its own workspace with Purchases, Payments, Expenses sync, and Full History.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Business
        </Button>
      </div>

      {/* Overall Summary Across Businesses */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Purchases + Opening</CardDescription>
            <CardTitle className="text-2xl">{formatCurrency(totalPurchasesAndOpening)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Paid Across Businesses</CardDescription>
            <CardTitle className="text-2xl text-emerald-500">{formatCurrency(totalPaid)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Balance To Pay</CardDescription>
            <CardTitle className="text-2xl text-rose-500">{formatCurrency(totalRemaining)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Search */}
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search business or owner..."
          className="pl-9"
        />
      </div>

      {/* Separate Business Cards Grid */}
      {isLoading ? (
        <div className="py-12 text-center text-sm text-muted-foreground">Loading businesses...</div>
      ) : filteredBusinesses.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No businesses added yet"
          description="Add a business (e.g. Mirror Point) to manage its own purchases, payments, and full transaction ledger."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Business
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filteredBusinesses.map((biz) => {
            const totalPurchases = purchasedByBiz.get(biz.id) || 0;
            const opening = Number(biz.opening_outstanding_balance || 0);
            const paid = paidByBiz.get(biz.id) || 0;
            const remaining = Number(biz.current_outstanding_balance || 0);
            const settled = remaining <= 0 && opening + totalPurchases > 0;

            return (
              <Card
                key={biz.id}
                onClick={() => navigate(`/owner/businesses/${biz.id}`)}
                className="group cursor-pointer transition-all hover:border-primary/60 hover:shadow-md"
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="truncate text-lg group-hover:text-primary">
                        {biz.company_name}
                      </CardTitle>
                      <CardDescription className="mt-1 flex items-center gap-1.5 text-xs">
                        <User className="h-3.5 w-3.5" />
                        {biz.contact_person || "—"}
                      </CardDescription>
                    </div>
                    {settled ? (
                      <Badge variant="success" className="gap-1">
                        <CheckCircle2 className="h-3 w-3" />
                        Paid Full
                      </Badge>
                    ) : (
                      <Badge variant={remaining > 0 ? "destructive" : "outline"}>
                        {remaining > 0 ? "Due" : "Clear"}
                      </Badge>
                    )}
                  </div>
                  {biz.phone && (
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Phone className="h-3 w-3" />
                      {biz.phone}
                    </p>
                  )}
                </CardHeader>

                <CardContent className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-muted/30 p-2.5 text-xs">
                    <div>
                      <p className="text-[10px] text-muted-foreground">Purchased</p>
                      <p className="font-semibold">{formatCurrency(opening + totalPurchases)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-muted-foreground">Paid</p>
                      <p className="font-semibold text-emerald-500">{formatCurrency(paid)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-muted-foreground">Balance</p>
                      <p className={`font-bold ${remaining > 0 ? "text-rose-500" : "text-emerald-500"}`}>
                        {formatCurrency(remaining)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs font-medium text-primary">
                    <span>Open {biz.company_name} Workspace</span>
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add Business Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Business</DialogTitle>
            <DialogDescription>
              Each business gets its own separate workspace for purchases, payments, and history.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={form.handleSubmit((vals) => createMutation.mutate(vals))} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Business / Company Name</Label>
              <Input placeholder="e.g. Mirror Point" {...form.register("company_name")} />
              {form.formState.errors.company_name && (
                <p className="text-xs text-destructive">
                  {form.formState.errors.company_name.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Owner Name</Label>
              <Input placeholder="e.g. Rajesh Kumar" {...form.register("owner_name")} />
              {form.formState.errors.owner_name && (
                <p className="text-xs text-destructive">
                  {form.formState.errors.owner_name.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Opening Balance / Payment Needed (₹)</Label>
              <Input type="number" step="0.01" placeholder="0.00" {...form.register("total_to_pay")} />
            </div>

            <div className="space-y-1.5">
              <Label>Phone (Optional)</Label>
              <Input placeholder="+91 98765 43210" {...form.register("phone")} />
            </div>

            <div className="space-y-1.5">
              <Label>Notes (Optional)</Label>
              <Textarea rows={2} placeholder="Materials supplied (e.g. Mirrors & glass)..." {...form.register("notes")} />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? "Creating..." : "Create & Open Business"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
