import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, Plus, Search, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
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
import { employeeSchema } from "@/lib/validations";
import { formatCurrency, formatDate } from "@/lib/utils";
import {
  createEmployee,
  fetchEmployeeHistory,
  listEmployees,
  softDeleteEmployee,
  updateEmployee,
} from "@/services/employeeService";
import { useAuthStore } from "@/stores/authStore";
import type { Employee } from "@/types/database";
import type { z } from "zod";

type EmployeeForm = z.infer<typeof employeeSchema>;

export function EmployeesPage() {
  const queryClient = useQueryClient();
  const { profile, hasPermission } = useAuthStore();
  const isOwner = profile?.role === "owner";
  const canViewSalary = isOwner || hasPermission("can_view_salaries");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive" | "archived">("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [viewing, setViewing] = useState<Employee | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Employee | null>(null);

  const { data: employees = [], isLoading } = useQuery({
    queryKey: ["employees", isOwner],
    queryFn: () => listEmployees(isOwner),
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
      salary_type: "monthly",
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
      salary_type: "monthly",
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

  const archiveMutation = useMutation({
    mutationFn: (id: string) => softDeleteEmployee(id),
    onSuccess: () => {
      toast.success("Employee archived (financial history preserved).");
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      setArchiveTarget(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Archive failed"),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Employee Directory</h1>
          <p className="text-xs text-muted-foreground">
            {isOwner
              ? "Manage employees, roles, and linked salary accounts."
              : "View authorized employee profiles. Use Employee Requests to propose additions or removals."}
          </p>
        </div>

        {isOwner && (
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Add Employee
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by ID, name, phone, or designation..."
              className="pl-8"
            />
          </div>
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as any)}>
            <SelectTrigger className="w-full sm:w-44">
              <SelectValue placeholder="Filter status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="inactive">Inactive</SelectItem>
              {isOwner && <SelectItem value="archived">Archived</SelectItem>}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Employees ({filtered.length})</CardTitle>
          <CardDescription>Soft deletion preserves all historical salary and project records.</CardDescription>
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
                      <Badge
                        variant={
                          emp.status === "active"
                            ? "success"
                            : emp.status === "archived"
                            ? "secondary"
                            : "warning"
                        }
                      >
                        {emp.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => setViewing(emp)}>
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        {isOwner && emp.status !== "archived" && (
                          <>
                            <Button size="sm" variant="outline" onClick={() => openEdit(emp)}>
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setArchiveTarget(emp)}
                              title="Archive Employee"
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
                  onValueChange={(v) => form.setValue("employment_type", v as any)}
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
                  onValueChange={(v) => form.setValue("status", v as any)}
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
                  onValueChange={(v) => form.setValue("salary_type", v as any)}
                >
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

      {/* View Employee Profile & Employment History */}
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

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(o) => !o && setArchiveTarget(null)}
        title="Archive Employee?"
        description={`Soft-delete ${archiveTarget?.full_name} (${archiveTarget?.employee_code})? Historical salary and project records will remain intact.`}
        confirmLabel="Archive Employee"
        destructive
        loading={archiveMutation.isPending}
        onConfirm={() => archiveTarget && archiveMutation.mutate(archiveTarget.id)}
      />
    </div>
  );
}
