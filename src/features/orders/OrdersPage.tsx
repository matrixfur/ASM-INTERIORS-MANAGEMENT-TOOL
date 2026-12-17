import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ClipboardList, Eye, Plus, Search, Users } from "lucide-react";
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
import { orderProjectSchema } from "@/lib/validations";
import { formatCurrency, formatDate } from "@/lib/utils";
import { listEmployees } from "@/services/employeeService";
import { listManagers } from "@/services/managerService";
import {
  createOrderProject,
  listProjects,
  setProjectEmployees,
  updateOrderProject,
} from "@/services/projectService";
import { useAuthStore } from "@/stores/authStore";
import type { Project } from "@/types/database";
import type { z } from "zod";

type OrderForm = z.infer<typeof orderProjectSchema>;

export function OrdersPage() {
  const queryClient = useQueryClient();
  const { profile, hasPermission } = useAuthStore();
  const isOwner = profile?.role === "owner";
  const canCreate = isOwner || hasPermission("can_create_projects");
  const canEdit = isOwner || hasPermission("can_edit_projects");
  const canAssign = isOwner || hasPermission("can_assign_employees");

  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [viewing, setViewing] = useState<Project | null>(null);
  const [assigning, setAssigning] = useState<Project | null>(null);
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);

  const { data: orders = [], isLoading } = useQuery({
    queryKey: ["projects"],
    queryFn: listProjects,
  });

  const { data: managers = [] } = useQuery({
    queryKey: ["managers"],
    queryFn: listManagers,
    enabled: isOwner,
  });

  const { data: employees = [] } = useQuery({
    queryKey: ["employees", false],
    queryFn: () => listEmployees(false),
    enabled: canAssign,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter(
      (o) =>
        !q ||
        o.order_code.toLowerCase().includes(q) ||
        o.project_name.toLowerCase().includes(q) ||
        (o.customer?.full_name || "").toLowerCase().includes(q) ||
        (o.customer?.phone || "").includes(q)
    );
  }, [orders, search]);

  const form = useForm<OrderForm>({
    resolver: zodResolver(orderProjectSchema),
    defaultValues: {
      customer_name: "",
      customer_phone: "",
      customer_email: "",
      customer_address: "",
      project_name: "",
      description: "",
      order_date: new Date().toISOString().slice(0, 10),
      start_date: "",
      expected_completion_date: "",
      duration_days: 30,
      budget: 0,
      assigned_manager_id: "",
      remarks: "",
    },
  });

  const createMutation = useMutation({
    mutationFn: (vals: OrderForm) =>
      createOrderProject(
        {
          ...vals,
          assigned_manager_id: isOwner ? vals.assigned_manager_id || profile!.id : profile!.id,
          employee_ids: selectedEmpIds,
        },
        profile!.id,
        profile!.full_name
      ),
    onSuccess: () => {
      toast.success("Customer order created and synced.");
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["manager-dashboard"] });
      form.reset();
      setSelectedEmpIds([]);
      setCreateOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to create order"),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, vals }: { id: string; vals: OrderForm }) =>
      updateOrderProject(id, {
        project_name: vals.project_name,
        description: vals.description || null,
        start_date: vals.start_date || null,
        expected_completion_date: vals.expected_completion_date || null,
        duration_days: vals.duration_days ?? null,
        budget: vals.budget,
        assigned_manager_id: isOwner
          ? vals.assigned_manager_id || undefined
          : undefined,
        remarks: vals.remarks || null,
      }),
    onSuccess: () => {
      toast.success("Order updated.");
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      setEditing(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to update order"),
  });

  const assignMutation = useMutation({
    mutationFn: () => setProjectEmployees(assigning!.id, selectedEmpIds, profile!.id),
    onSuccess: () => {
      toast.success("Assigned employees updated.");
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      setAssigning(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Assignment failed"),
  });

  const openEdit = (ord: Project) => {
    setEditing(ord);
    form.reset({
      customer_name: ord.customer?.full_name || "Customer",
      customer_phone: ord.customer?.phone || "0000000",
      customer_email: ord.customer?.email || "",
      customer_address: ord.customer?.address || "",
      project_name: ord.project_name,
      description: ord.description || "",
      order_date: ord.order_date,
      start_date: ord.start_date || "",
      expected_completion_date: ord.expected_completion_date || "",
      duration_days: ord.duration_days ?? 0,
      budget: Number(ord.budget),
      assigned_manager_id: ord.assigned_manager_id || "",
      remarks: ord.remarks || "",
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Customer Orders</h1>
          <p className="text-xs text-muted-foreground">
            Create customer interior orders, assign teams, and track project budgets.
          </p>
        </div>

        {canCreate && (
          <Button
            onClick={() => {
              setSelectedEmpIds([]);
              form.reset({
                customer_name: "",
                customer_phone: "",
                customer_email: "",
                customer_address: "",
                project_name: "",
                description: "",
                order_date: new Date().toISOString().slice(0, 10),
                start_date: "",
                expected_completion_date: "",
                duration_days: 30,
                budget: 0,
                assigned_manager_id: "",
                remarks: "",
              });
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            New Customer Order
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Order ID, project name, customer name or phone..."
              className="pl-8"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Orders ({filtered.length})</CardTitle>
          <CardDescription>
            {isOwner ? "All orders across every manager" : "Orders created by or assigned to you"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="py-8 text-center text-xs text-muted-foreground">Loading orders...</p>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No orders found"
              description="Create your first customer order to start tracking interior work."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order ID</TableHead>
                  <TableHead>Project & Customer</TableHead>
                  <TableHead>Dates</TableHead>
                  <TableHead>Budget</TableHead>
                  <TableHead>Manager</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((ord) => (
                  <TableRow key={ord.id}>
                    <TableCell className="font-mono text-xs">{ord.order_code}</TableCell>
                    <TableCell>
                      <p className="font-medium">{ord.project_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {ord.customer?.full_name} • {ord.customer?.phone}
                      </p>
                    </TableCell>
                    <TableCell className="text-xs">
                      <p>Ordered: {formatDate(ord.order_date)}</p>
                      <p className="text-muted-foreground">
                        Due: {formatDate(ord.expected_completion_date)}
                      </p>
                    </TableCell>
                    <TableCell className="text-xs font-semibold">
                      {formatCurrency(ord.budget)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {ord.assigned_manager?.full_name || "Unassigned"}
                    </TableCell>
                    <TableCell>
                      <Badge>{ord.current_status}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => setViewing(ord)}>
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        {canAssign && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setAssigning(ord);
                              setSelectedEmpIds(
                                (ord.project_employees ?? []).map((pe) => pe.employee_id)
                              );
                            }}
                            title="Assign Employees"
                          >
                            <Users className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {canEdit && (
                          <Button size="sm" variant="outline" onClick={() => openEdit(ord)}>
                            Edit
                          </Button>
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

      {/* Create / Edit Order Modal */}
      <Dialog
        open={createOpen || Boolean(editing)}
        onOpenChange={(o) => {
          if (!o) {
            setCreateOpen(false);
            setEditing(null);
          }
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Edit Order ${editing.order_code}` : "Create Customer Order"}
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={form.handleSubmit((vals) =>
              editing
                ? updateMutation.mutate({ id: editing.id, vals })
                : createMutation.mutate(vals)
            )}
            className="space-y-4"
          >
            {!editing && (
              <div className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Customer Name</Label>
                  <Input {...form.register("customer_name")} />
                </div>
                <div className="space-y-1.5">
                  <Label>Customer Phone</Label>
                  <Input {...form.register("customer_phone")} />
                </div>
                <div className="space-y-1.5">
                  <Label>Customer Email</Label>
                  <Input type="email" {...form.register("customer_email")} />
                </div>
                <div className="space-y-1.5">
                  <Label>Site / Customer Address</Label>
                  <Input {...form.register("customer_address")} />
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Project Name</Label>
                <Input {...form.register("project_name")} placeholder="e.g. Villa Modular Kitchen & Wardrobe" />
              </div>
              <div className="space-y-1.5">
                <Label>Order Date</Label>
                <Input type="date" {...form.register("order_date")} disabled={Boolean(editing)} />
              </div>
              <div className="space-y-1.5">
                <Label>Start Date</Label>
                <Input type="date" {...form.register("start_date")} />
              </div>
              <div className="space-y-1.5">
                <Label>Project Deadline (Expected Completion) *</Label>
                <Input type="date" {...form.register("expected_completion_date")} />
                {form.formState.errors.expected_completion_date && (
                  <p className="text-xs text-destructive">
                    {form.formState.errors.expected_completion_date.message}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Project Duration (Days)</Label>
                <Input type="number" {...form.register("duration_days")} />
              </div>
              <div className="space-y-1.5">
                <Label>Project Budget (INR)</Label>
                <Input type="number" step="0.01" {...form.register("budget")} />
              </div>
              {isOwner && (
                <div className="space-y-1.5">
                  <Label>Assigned Manager</Label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    {...form.register("assigned_manager_id")}
                  >
                    <option value="">Owner / Unassigned</option>
                    {managers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.full_name} ({m.manager_code})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Project Description</Label>
              <Textarea {...form.register("description")} />
            </div>
            <div className="space-y-1.5">
              <Label>Remarks</Label>
              <Input {...form.register("remarks")} />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setCreateOpen(false);
                  setEditing(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {editing ? "Save Order Changes" : "Create Order"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* View Complete Order Info */}
      <Dialog open={Boolean(viewing)} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {viewing?.order_code} • {viewing?.project_name}
            </DialogTitle>
            <DialogDescription>Status: {viewing?.current_status}</DialogDescription>
          </DialogHeader>
          {viewing && (
            <div className="space-y-3 text-xs">
              <div className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2">
                <p>
                  <span className="font-semibold">Customer:</span> {viewing.customer?.full_name}
                </p>
                <p>
                  <span className="font-semibold">Phone:</span> {viewing.customer?.phone}
                </p>
                <p>
                  <span className="font-semibold">Address:</span> {viewing.customer?.address || "—"}
                </p>
                <p>
                  <span className="font-semibold">Budget:</span> {formatCurrency(viewing.budget)}
                </p>
                <p>
                  <span className="font-semibold">Order Date:</span> {formatDate(viewing.order_date)}
                </p>
                <p>
                  <span className="font-semibold">Expected Completion:</span>{" "}
                  {formatDate(viewing.expected_completion_date)}
                </p>
              </div>
              <div>
                <p className="font-semibold">Description:</p>
                <p className="mt-1 text-muted-foreground">{viewing.description || "—"}</p>
              </div>
              <div>
                <p className="font-semibold">Assigned Team:</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {(viewing.project_employees ?? []).length === 0 ? (
                    <span className="text-muted-foreground">No employees assigned yet.</span>
                  ) : (
                    viewing.project_employees?.map((pe) => (
                      <Badge key={pe.employee_id} variant="outline">
                        {pe.employee?.employee_code} • {pe.employee?.full_name}
                      </Badge>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Assign Employees Modal */}
      <Dialog open={Boolean(assigning)} onOpenChange={(o) => !o && setAssigning(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Assign Employees • {assigning?.order_code}</DialogTitle>
            <DialogDescription>{assigning?.project_name}</DialogDescription>
          </DialogHeader>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {employees.map((emp) => {
              const checked = selectedEmpIds.includes(emp.id);
              return (
                <label
                  key={emp.id}
                  className="flex cursor-pointer items-center justify-between rounded-md border border-border p-2.5 text-xs hover:bg-muted/40"
                >
                  <span>
                    <span className="font-semibold">{emp.full_name}</span> ({emp.designation})
                  </span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedEmpIds((prev) => [...prev, emp.id]);
                      } else {
                        setSelectedEmpIds((prev) => prev.filter((id) => id !== emp.id));
                      }
                    }}
                  />
                </label>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssigning(null)}>
              Cancel
            </Button>
            <Button onClick={() => assignMutation.mutate()} disabled={assignMutation.isPending}>
              Save Assignments
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
