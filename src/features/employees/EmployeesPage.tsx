import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { format } from "date-fns";
import {
  Archive,
  Eye,
  HandCoins,
  History,
  Plus,
  Search,
  Trash2,
  Users,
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
import { employeeSchema } from "@/lib/validations";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils";
import {
  createEmployee,
  fetchEmployeeHistory,
  listDeletedEmployees,
  listEmployees,
  permanentlyDeleteEmployee,
  updateEmployee,
} from "@/services/employeeService";
import { recordSalaryAdvance } from "@/services/salaryService";
import { useAuthStore } from "@/stores/authStore";
import type { DeletedEmployee, Employee, PaymentMethod } from "@/types/database";
import type { z } from "zod";

type EmployeeForm = z.infer<typeof employeeSchema>;

export function EmployeesPage() {
  const queryClient = useQueryClient();
  const { profile, hasPermission } = useAuthStore();
  const isOwner = profile?.role === "owner";
  const canViewSalary = isOwner || hasPermission("can_view_salaries");
  const canManageSalary = isOwner || hasPermission("can_manage_salaries");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [viewing, setViewing] = useState<Employee | null>(null);

  // Permanent deletion modal
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [deleteReason, setDeleteReason] = useState("");

  // Deleted employee full history modal
  const [viewingDeleted, setViewingDeleted] = useState<DeletedEmployee | null>(null);

  // Quick Advance modal directly from Employee row
  const [advEmployee, setAdvEmployee] = useState<Employee | null>(null);
  const [advAmount, setAdvAmount] = useState("");
  const [advDate, setAdvDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [advMethod, setAdvMethod] = useState<PaymentMethod>("cash");
  const [advRef, setAdvRef] = useState("");
  const [advRemarks, setAdvRemarks] = useState("");

  const { data: employees = [], isLoading } = useQuery({
    queryKey: ["employees", false],
    queryFn: () => listEmployees(false),
  });

  const { data: deletedEmployees = [], isLoading: loadingDeleted } = useQuery({
    queryKey: ["deleted-employees"],
    queryFn: listDeletedEmployees,
    enabled: isOwner,
  });

  const { data: history } = useQuery({
    queryKey: ["employee-history", viewing?.id],
    queryFn: () => fetchEmployeeHistory(viewing!.id),
    enabled: Boolean(viewing?.id),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((emp) => {
      if (statusFilter !== "all" && emp.status !== statusFilter) return false;
      if (!q) return true;
      return (
        emp.full_name.toLowerCase().includes(q) ||
        emp.employee_code.toLowerCase().includes(q) ||
        emp.designation.toLowerCase().includes(q) ||
        emp.phone.toLowerCase().includes(q)
      );
    });
  }, [employees, search, statusFilter]);

  const form = useForm<EmployeeForm>({
    resolver: zodResolver(employeeSchema),
    defaultValues: {
      full_name: "",
      phone: "",
      address: "",
      designation: "",
      joining_date: new Date().toISOString().slice(0, 10),
      employment_type: "full_time",
      salary_type: "daily",
      salary_amount: 0,
      status: "active",
      notes: "",
    },
  });

  const openCreate = () => {
    setEditing(null);
    form.reset({
      full_name: "",
      phone: "",
      address: "",
      designation: "",
      joining_date: new Date().toISOString().slice(0, 10),
      employment_type: "full_time",
      salary_type: "daily",
      salary_amount: 0,
      status: "active",
      notes: "",
    });
    setFormOpen(true);
  };

  const openEdit = (emp: Employee) => {
    setEditing(emp);
    form.reset({
      full_name: emp.full_name,
      phone: emp.phone,
      address: emp.address || "",
      designation: emp.designation,
      joining_date: emp.joining_date,
      employment_type: emp.employment_type,
      salary_type: emp.salary_type,
      salary_amount: Number(emp.salary_amount),
      status: emp.status === "inactive" ? "inactive" : "active",
      notes: emp.notes || "",
    });
    setFormOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async (vals: EmployeeForm) => {
      if (editing) {
        return updateEmployee(
          editing.id,
          {
            ...vals,
            address: vals.address || null,
            notes: vals.notes || null,
          },
          profile!.id
        );
      }
      return createEmployee(
        {
          ...vals,
          address: vals.address || null,
          notes: vals.notes || null,
        },
        profile!.id
      );
    },
    onSuccess: () => {
      toast.success(editing ? "Employee updated." : "Employee added and salary account initialized.");
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      setFormOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to save employee"),
  });

  const permDeleteMutation = useMutation({
    mutationFn: () => permanentlyDeleteEmployee(deleteTarget!.id, deleteReason),
    onSuccess: () => {
      toast.success("Employee permanently deleted; full history saved in Deleted Employees.");
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["deleted-employees"] });
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-day"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      setDeleteTarget(null);
      setDeleteReason("");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Delete failed"),
  });

  const advanceMutation = useMutation({
    mutationFn: () =>
      recordSalaryAdvance(
        {
          employee_id: advEmployee!.id,
          amount: Number(advAmount),
          advance_date: advDate,
          payment_method: advMethod,
          reference_number: advRef || undefined,
          remarks: advRemarks || undefined,
        },
        profile!.id
      ),
    onSuccess: () => {
      toast.success(`Advance recorded for ${advEmployee?.full_name}.`);
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
      queryClient.invalidateQueries({ queryKey: ["employee-history"] });
      setAdvEmployee(null);
      setAdvAmount("");
      setAdvRef("");
      setAdvRemarks("");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Advance failed"),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Employee Directory</h1>
          <p className="text-xs text-muted-foreground">
            {isOwner
              ? "Manage employees, give advances, and review permanently deleted employee history."
              : "View authorized employee profiles and issue advances when authorized."}
          </p>
        </div>

        {isOwner && (
          <Button onClick={openCreate} className="bg-cobalt-600 text-white hover:bg-cobalt-500">
            <Plus className="h-4 w-4" />
            Add Employee
          </Button>
        )}
      </div>

      <Tabs defaultValue="directory">
        <TabsList>
          <TabsTrigger value="directory">Employees ({employees.length})</TabsTrigger>
          {isOwner && (
            <TabsTrigger value="deleted">
              Deleted Employees ({deletedEmployees.length})
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="directory" className="space-y-4">
          <Card className="rounded-2xl">
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by ID, name, phone, or designation..."
                  className="pl-8"
                />
              </div>
              <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as "all" | "active" | "inactive")}>
                <SelectTrigger className="w-full sm:w-44">
                  <SelectValue placeholder="Filter status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </CardContent>
          </Card>

          <Card className="rounded-2xl">
            <CardHeader>
              <CardTitle>Active Workforce ({filtered.length})</CardTitle>
              <CardDescription>
                Deleting an employee removes them permanently while preserving their full history in Deleted Employees.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <p className="py-8 text-center text-xs text-muted-foreground">Loading employees...</p>
              ) : filtered.length === 0 ? (
                <EmptyState
                  icon={Users}
                  title="No employees found"
                  description="Adjust your search filter or add a new employee."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Emp ID</TableHead>
                      <TableHead>Name & Phone</TableHead>
                      <TableHead>Designation</TableHead>
                      <TableHead>Type</TableHead>
                      {canViewSalary && <TableHead>Salary</TableHead>}
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((emp) => (
                      <TableRow key={emp.id}>
                        <TableCell className="font-mono text-xs">{emp.employee_code}</TableCell>
                        <TableCell>
                          <p className="font-medium">{emp.full_name}</p>
                          <p className="text-xs text-muted-foreground">{emp.phone}</p>
                        </TableCell>
                        <TableCell className="text-xs">{emp.designation}</TableCell>
                        <TableCell className="text-xs capitalize">
                          {emp.employment_type.replace("_", " ")}
                        </TableCell>
                        {canViewSalary && (
                          <TableCell className="text-xs font-medium">
                            {formatCurrency(emp.salary_amount)} / {emp.salary_type}
                          </TableCell>
                        )}
                        <TableCell>
                          <Badge variant={emp.status === "active" ? "success" : "warning"}>
                            {emp.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setViewing(emp)}
                              title="Profile & History"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                            {canManageSalary && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setAdvEmployee(emp)}
                                title="Give Advance"
                              >
                                <HandCoins className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                              </Button>
                            )}
                            {isOwner && (
                              <>
                                <Button size="sm" variant="outline" onClick={() => openEdit(emp)}>
                                  Edit
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setDeleteTarget(emp)}
                                  title="Permanently Delete Employee"
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {isOwner && (
          <TabsContent value="deleted">
            <Card className="rounded-2xl">
              <CardHeader>
                <CardTitle>Deleted Employees History ({deletedEmployees.length})</CardTitle>
                <CardDescription>
                  Complete archived history (attendance shifts, salary payments, advances, and projects) of permanently deleted employees.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {loadingDeleted ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    Loading deleted employee archive...
                  </p>
                ) : deletedEmployees.length === 0 ? (
                  <EmptyState
                    icon={Archive}
                    title="No deleted employees"
                    description="When you permanently delete an employee, their complete historical record is safely stored here."
                  />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Old ID</TableHead>
                        <TableHead>Name & Designation</TableHead>
                        <TableHead>Deleted Date</TableHead>
                        <TableHead>Total Shifts</TableHead>
                        <TableHead>Total Paid</TableHead>
                        <TableHead>Advances (Open)</TableHead>
                        <TableHead className="text-right">History</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {deletedEmployees.map((de) => (
                        <TableRow key={de.id}>
                          <TableCell className="font-mono text-xs">{de.employee_code}</TableCell>
                          <TableCell>
                            <p className="font-medium">{de.full_name}</p>
                            <p className="text-xs text-muted-foreground">
                              {de.designation} • {de.phone}
                            </p>
                          </TableCell>
                          <TableCell className="text-xs">
                            <p>{formatDateTime(de.deleted_at)}</p>
                            {de.deletion_reason && (
                              <p className="text-muted-foreground">{de.deletion_reason}</p>
                            )}
                          </TableCell>
                          <TableCell className="text-xs font-semibold">
                            {de.total_shifts_worked} shifts
                          </TableCell>
                          <TableCell className="text-xs font-semibold">
                            {formatCurrency(de.total_salary_paid)}
                          </TableCell>
                          <TableCell className="text-xs">
                            {formatCurrency(de.total_advances_taken)}{" "}
                            <span className="text-muted-foreground">
                              ({formatCurrency(de.outstanding_advance_at_deletion)} open)
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setViewingDeleted(de)}
                            >
                              <History className="h-3.5 w-3.5" />
                              View Full History
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      {/* Add / Edit Employee Modal (Owner Only) */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing.full_name}` : "Add New Employee"}</DialogTitle>
            <DialogDescription>
              Automatically maintains an individual salary account for this employee.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Full Name</Label>
                <Input {...form.register("full_name")} />
                {form.formState.errors.full_name && (
                  <p className="text-xs text-destructive">{form.formState.errors.full_name.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Phone Number</Label>
                <Input {...form.register("phone")} />
                {form.formState.errors.phone && (
                  <p className="text-xs text-destructive">{form.formState.errors.phone.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Designation</Label>
                <Input {...form.register("designation")} placeholder="e.g. Senior Carpenter" />
              </div>
              <div className="space-y-1.5">
                <Label>Joining Date</Label>
                <Input type="date" {...form.register("joining_date")} />
              </div>
              <div className="space-y-1.5">
                <Label>Employment Type</Label>
                <Select
                  value={form.watch("employment_type")}
                  onValueChange={(v) =>
                    form.setValue("employment_type", v as EmployeeForm["employment_type"])
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="full_time">Full Time</SelectItem>
                    <SelectItem value="part_time">Part Time</SelectItem>
                    <SelectItem value="contract">Contract</SelectItem>
                    <SelectItem value="daily_worker">Daily Worker</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select
                  value={form.watch("status")}
                  onValueChange={(v) => form.setValue("status", v as "active" | "inactive")}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Salary Type</Label>
                <Select
                  value={form.watch("salary_type")}
                  onValueChange={(v) => form.setValue("salary_type", v as "daily" | "monthly")}
                >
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
                <Label>Salary Amount (INR)</Label>
                <Input type="number" step="0.01" {...form.register("salary_amount")} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Address</Label>
              <Input {...form.register("address")} />
            </div>
            <div className="space-y-1.5">
              <Label>Notes</Label>
              <Textarea {...form.register("notes")} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? "Saving..." : "Save Employee"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Give Advance Directly From Employee */}
      <Dialog open={Boolean(advEmployee)} onOpenChange={(o) => !o && setAdvEmployee(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Give Advance • {advEmployee?.full_name}</DialogTitle>
            <DialogDescription>
              Paid advances can be retaken from future weekend salary payouts or settled directly in full.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Advance Amount (INR)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={advAmount}
                  onChange={(e) => setAdvAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Date</Label>
                <Input type="date" value={advDate} onChange={(e) => setAdvDate(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Payment Method</Label>
              <Select value={advMethod} onValueChange={(v) => setAdvMethod(v as PaymentMethod)}>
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
              <Label>Reference Number</Label>
              <Input value={advRef} onChange={(e) => setAdvRef(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Remarks</Label>
              <Input value={advRemarks} onChange={(e) => setAdvRemarks(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdvEmployee(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => advanceMutation.mutate()}
              disabled={!advAmount || Number(advAmount) <= 0 || advanceMutation.isPending}
            >
              {advanceMutation.isPending ? "Saving..." : "Pay Advance"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View Active Employee Profile & History */}
      <Dialog open={Boolean(viewing)} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {viewing?.employee_code} • {viewing?.full_name}
            </DialogTitle>
            <DialogDescription>
              {viewing?.designation} • Joined {formatDate(viewing?.joining_date)}
            </DialogDescription>
          </DialogHeader>
          {viewing && (
            <div className="space-y-4 text-xs">
              <div className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2">
                <p>
                  <span className="font-semibold">Phone:</span> {viewing.phone}
                </p>
                <p>
                  <span className="font-semibold">Type:</span>{" "}
                  {viewing.employment_type.replace("_", " ")}
                </p>
                <p>
                  <span className="font-semibold">Address:</span> {viewing.address || "—"}
                </p>
                {canViewSalary && (
                  <p>
                    <span className="font-semibold">Rate:</span>{" "}
                    {formatCurrency(viewing.salary_amount)} ({viewing.salary_type})
                  </p>
                )}
              </div>

              <div>
                <h4 className="mb-2 font-semibold uppercase tracking-wider text-muted-foreground">
                  Assigned Projects History
                </h4>
                <div className="space-y-1.5">
                  {(history?.projects ?? []).length === 0 ? (
                    <p className="text-muted-foreground">No project assignments recorded.</p>
                  ) : (
                    history?.projects.map((pe: any) => (
                      <div key={pe.id} className="flex justify-between rounded border border-border p-2">
                        <span>
                          {pe.project?.order_code} • {pe.project?.project_name}
                        </span>
                        <Badge variant="outline">{pe.project?.current_status}</Badge>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {canViewSalary && (
                <div>
                  <h4 className="mb-2 font-semibold uppercase tracking-wider text-muted-foreground">
                    Recent Salary Payments
                  </h4>
                  <div className="space-y-1.5">
                    {(history?.salaryPayments ?? []).length === 0 ? (
                      <p className="text-muted-foreground">No salary payments recorded yet.</p>
                    ) : (
                      history?.salaryPayments.map((sp: any) => (
                        <div key={sp.id} className="flex justify-between rounded border border-border p-2">
                          <span>
                            {sp.salary_month} • Paid {formatDate(sp.payment_date)}
                          </span>
                          <span className="font-semibold">{formatCurrency(sp.net_paid)}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Permanent Delete Confirmation Modal */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Permanently Delete {deleteTarget?.full_name}?</DialogTitle>
            <DialogDescription>
              This permanently removes {deleteTarget?.employee_code} from active Employees, Attendance, and Payroll, and archives their complete history inside Deleted Employees.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Reason for Deletion (optional)</Label>
            <Input
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="e.g. Left company / contract ended"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => permDeleteMutation.mutate()}
              disabled={permDeleteMutation.isPending}
            >
              {permDeleteMutation.isPending ? "Deleting..." : "Permanently Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View Deleted Employee Complete History Modal */}
      <Dialog open={Boolean(viewingDeleted)} onOpenChange={(o) => !o && setViewingDeleted(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              Deleted Employee Archive • {viewingDeleted?.employee_code} ({viewingDeleted?.full_name})
            </DialogTitle>
            <DialogDescription>
              {viewingDeleted?.designation} • Deleted {formatDateTime(viewingDeleted?.deleted_at)}
              {viewingDeleted?.deletion_reason ? ` • Reason: ${viewingDeleted.deletion_reason}` : ""}
            </DialogDescription>
          </DialogHeader>
          {viewingDeleted && (
            <div className="space-y-4 text-xs">
              <div className="grid gap-2 rounded-xl border border-border bg-muted/30 p-3 sm:grid-cols-4">
                <div>
                  <span className="text-muted-foreground">Total Shifts</span>
                  <p className="font-bold">{viewingDeleted.total_shifts_worked}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Salary Paid</span>
                  <p className="font-bold">{formatCurrency(viewingDeleted.total_salary_paid)}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Total Advances</span>
                  <p className="font-bold">{formatCurrency(viewingDeleted.total_advances_taken)}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Open Advance at Exit</span>
                  <p className="font-bold text-amber-600 dark:text-amber-400">
                    {formatCurrency(viewingDeleted.outstanding_advance_at_deletion)}
                  </p>
                </div>
              </div>

              <Tabs defaultValue="attendance">
                <TabsList>
                  <TabsTrigger value="attendance">
                    Shifts ({viewingDeleted.attendance_history.length})
                  </TabsTrigger>
                  <TabsTrigger value="payments">
                    Salary Payments ({viewingDeleted.salary_payments_history.length})
                  </TabsTrigger>
                  <TabsTrigger value="advances">
                    Advances ({viewingDeleted.salary_advances_history.length})
                  </TabsTrigger>
                  <TabsTrigger value="projects">
                    Projects ({viewingDeleted.projects_history.length})
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="attendance" className="max-h-60 overflow-y-auto space-y-1.5">
                  {viewingDeleted.attendance_history.length === 0 ? (
                    <p className="py-4 text-muted-foreground">No shift attendance history.</p>
                  ) : (
                    viewingDeleted.attendance_history.map((a) => (
                      <div key={a.id} className="flex justify-between rounded border border-border p-2">
                        <span>{formatDate(a.attendance_date)}</span>
                        <span>{a.shift_multiplier}x shift</span>
                        <span className="font-semibold">{formatCurrency(a.earned_amount)}</span>
                      </div>
                    ))
                  )}
                </TabsContent>

                <TabsContent value="payments" className="max-h-60 overflow-y-auto space-y-1.5">
                  {viewingDeleted.salary_payments_history.length === 0 ? (
                    <p className="py-4 text-muted-foreground">No salary payment history.</p>
                  ) : (
                    viewingDeleted.salary_payments_history.map((p) => (
                      <div key={p.id} className="flex justify-between rounded border border-border p-2">
                        <span>
                          {formatDate(p.payment_date)} ({p.salary_month})
                        </span>
                        <span className="font-semibold">{formatCurrency(p.net_paid)}</span>
                      </div>
                    ))
                  )}
                </TabsContent>

                <TabsContent value="advances" className="max-h-60 overflow-y-auto space-y-1.5">
                  {viewingDeleted.salary_advances_history.length === 0 ? (
                    <p className="py-4 text-muted-foreground">No advance history.</p>
                  ) : (
                    viewingDeleted.salary_advances_history.map((adv) => (
                      <div key={adv.id} className="flex justify-between rounded border border-border p-2">
                        <span>{formatDate(adv.advance_date)}</span>
                        <span>Given: {formatCurrency(adv.amount)}</span>
                        <span>Remaining: {formatCurrency(adv.remaining_amount)}</span>
                      </div>
                    ))
                  )}
                </TabsContent>

                <TabsContent value="projects" className="max-h-60 overflow-y-auto space-y-1.5">
                  {viewingDeleted.projects_history.length === 0 ? (
                    <p className="py-4 text-muted-foreground">No project assignment history.</p>
                  ) : (
                    viewingDeleted.projects_history.map((pr, i) => (
                      <div key={i} className="flex justify-between rounded border border-border p-2">
                        <span>
                          {pr.order_code} • {pr.project_name}
                        </span>
                        <Badge variant="outline">{pr.current_status}</Badge>
                      </div>
                    ))
                  )}
                </TabsContent>
              </Tabs>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
