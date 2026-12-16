import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { BookOpen, CreditCard, Plus } from "lucide-react";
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
import { calculateLenderLedgerStats } from "@/lib/financeAnalytics";
import { lenderSchema } from "@/lib/validations";
import { formatCurrency, formatDate } from "@/lib/utils";
import { createLender, listLenderLedger, listLenders } from "@/services/lenderService";
import { useAuthStore } from "@/stores/authStore";
import type { Lender } from "@/types/database";
import type { z } from "zod";

type LenderForm = z.infer<typeof lenderSchema>;

export function LendersPage() {
  const queryClient = useQueryClient();
  const profile = useAuthStore((s) => s.profile);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedLender, setSelectedLender] = useState<Lender | null>(null);

  const { data: lenders = [], isLoading } = useQuery({
    queryKey: ["lenders"],
    queryFn: listLenders,
  });

  const { data: ledger } = useQuery({
    queryKey: ["lender-ledger"],
    queryFn: () => listLenderLedger(),
  });

  const form = useForm<LenderForm>({
    resolver: zodResolver(lenderSchema),
    defaultValues: {
      company_name: "",
      contact_person: "",
      phone: "",
      opening_outstanding_balance: 0,
      credit_limit: 0,
      interest_rate: 0,
      due_date: "",
      notes: "",
    },
  });

  const createMutation = useMutation({
    mutationFn: (vals: LenderForm) => createLender(vals, profile!.id),
    onSuccess: () => {
      toast.success("Lender added with independent ledger.");
      queryClient.invalidateQueries({ queryKey: ["lenders"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      form.reset();
      setCreateOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to create lender"),
  });

  const loans = ledger?.loans ?? [];
  const payments = ledger?.payments ?? [];

  const totalOutstanding = lenders.reduce(
    (sum, l) => sum + Number(l.current_outstanding_balance || 0),
    0
  );

  const selectedLoans = selectedLender
    ? loans.filter((l) => l.lender_id === selectedLender.id)
    : [];
  const selectedPayments = selectedLender
    ? payments.filter((p) => p.lender_id === selectedLender.id)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Lenders & Credit Management</h1>
          <p className="text-xs text-muted-foreground">
            Independent lender ledgers synced automatically from Company Accounts transactions.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Lender / Credit Company
        </Button>
      </div>

      <Card className="border-primary/30">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div>
            <p className="text-xs uppercase tracking-wider text-muted-foreground">
              Total Outstanding Credit Liability
            </p>
            <p className="mt-1 text-2xl font-bold text-primary">
              {formatCurrency(totalOutstanding)}
            </p>
          </div>
          <p className="max-w-md text-xs text-muted-foreground">
            To repay principal, pay interest, or draw new credit, record the transaction in{" "}
            <strong className="text-foreground">Company Accounts</strong> and select the lender—both
            ledgers update atomically without duplicate entries.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Registered Lenders ({lenders.length})</CardTitle>
          <CardDescription>Principal repayments reduce liability; interest payments record separately.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="py-8 text-center text-xs text-muted-foreground">Loading lenders...</p>
          ) : lenders.length === 0 ? (
            <EmptyState
              icon={CreditCard}
              title="No lenders added yet"
              description="Add credit companies or lenders to track disbursements, principal repayments, and interest."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Lender ID</TableHead>
                  <TableHead>Company & Contact</TableHead>
                  <TableHead>Opening Balance</TableHead>
                  <TableHead>Credit Received</TableHead>
                  <TableHead>Principal Repaid</TableHead>
                  <TableHead>Interest Paid</TableHead>
                  <TableHead>Outstanding</TableHead>
                  <TableHead className="text-right">Ledger</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lenders.map((l) => {
                  const stats = calculateLenderLedgerStats(l, loans, payments);
                  return (
                    <TableRow key={l.id}>
                      <TableCell className="font-mono text-xs">{l.lender_code}</TableCell>
                      <TableCell>
                        <p className="font-medium">{l.company_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {l.contact_person || "—"} {l.phone ? `• ${l.phone}` : ""}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs">{formatCurrency(stats.openingBalance)}</TableCell>
                      <TableCell className="text-xs">{formatCurrency(stats.totalCreditReceived)}</TableCell>
                      <TableCell className="text-xs text-emerald-500">
                        {formatCurrency(stats.totalPrincipalRepaid)}
                      </TableCell>
                      <TableCell className="text-xs text-amber-500">
                        {formatCurrency(stats.interestPaid)}
                      </TableCell>
                      <TableCell className="text-sm font-bold text-primary">
                        {formatCurrency(stats.outstandingBalance)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" onClick={() => setSelectedLender(l)}>
                          <BookOpen className="h-3.5 w-3.5" />
                          View Ledger
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Add Lender Modal */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Add Lender / Credit Company</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={form.handleSubmit((v) => createMutation.mutate(v))}
            className="space-y-3"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Company Name</Label>
                <Input {...form.register("company_name")} placeholder="e.g. ABC Finance" />
              </div>
              <div className="space-y-1.5">
                <Label>Contact Person</Label>
                <Input {...form.register("contact_person")} />
              </div>
              <div className="space-y-1.5">
                <Label>Phone Number</Label>
                <Input {...form.register("phone")} />
              </div>
              <div className="space-y-1.5">
                <Label>Opening Outstanding Balance (INR)</Label>
                <Input type="number" step="0.01" {...form.register("opening_outstanding_balance")} />
              </div>
              <div className="space-y-1.5">
                <Label>Credit Limit (INR)</Label>
                <Input type="number" step="0.01" {...form.register("credit_limit")} />
              </div>
              <div className="space-y-1.5">
                <Label>Interest Rate (% p.a.)</Label>
                <Input type="number" step="0.01" {...form.register("interest_rate")} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Due Date (optional)</Label>
                <Input type="date" {...form.register("due_date")} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Notes</Label>
              <Textarea {...form.register("notes")} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                Create Lender
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Lender Individual Ledger Modal */}
      <Dialog open={Boolean(selectedLender)} onOpenChange={(o) => !o && setSelectedLender(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {selectedLender?.lender_code} • {selectedLender?.company_name} Ledger
            </DialogTitle>
            <DialogDescription>
              Current Outstanding: {formatCurrency(selectedLender?.current_outstanding_balance)} •
              Credit Limit: {formatCurrency(selectedLender?.credit_limit)} • Rate:{" "}
              {selectedLender?.interest_rate}%
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Loans / Credit Received ({selectedLoans.length})
              </h4>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {selectedLoans.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No additional loan drawdowns recorded.</p>
                ) : (
                  selectedLoans.map((loan) => (
                    <div key={loan.id} className="rounded border border-border p-2.5 text-xs">
                      <div className="flex justify-between font-semibold">
                        <span>{formatDate(loan.disbursement_date)}</span>
                        <span>+{formatCurrency(loan.principal_amount)}</span>
                      </div>
                      <p className="text-muted-foreground mt-0.5">{loan.notes || "Loan drawdown"}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Repayments & Interest History ({selectedPayments.length})
              </h4>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {selectedPayments.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No repayments recorded yet.</p>
                ) : (
                  selectedPayments.map((p) => (
                    <div key={p.id} className="rounded border border-border p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{formatDate(p.payment_date)}</span>
                        <Badge variant={p.payment_type === "principal" ? "success" : "warning"}>
                          {p.payment_type}
                        </Badge>
                        <span className="font-semibold">{formatCurrency(p.amount)}</span>
                      </div>
                      <p className="text-muted-foreground mt-0.5">{p.notes || p.payment_method}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
