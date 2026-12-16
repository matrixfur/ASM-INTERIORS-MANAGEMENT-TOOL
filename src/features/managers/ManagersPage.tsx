import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Activity,
  KeyRound,
  Plus,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
} from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createManagerSchema } from "@/lib/validations";
import { formatDate, formatDateTime } from "@/lib/utils";
import {
  createManagerAccount,
  deleteManagerAccount,
  fetchManagerDetails,
  listManagers,
  resetManagerPassword,
  setManagerAccountStatus,
  updateManagerPermissions,
  updateManagerProfile,
} from "@/services/managerService";
import type { ManagerPermissions, ManagerWithPermissions } from "@/types/database";
import type { z } from "zod";

type CreateManagerForm = z.infer<typeof createManagerSchema>;

const PERMISSION_FLAGS: Array<{
  key: keyof Omit<ManagerPermissions, "manager_id" | "updated_at">;
  label: string;
  desc: string;
}> = [
  { key: "can_view_employees", label: "Employee Viewing", desc: "View employee directory & profiles" },
  {
    key: "can_submit_employee_requests",
    label: "Employee Request Submission",
    desc: "Submit addition & deletion requests for Owner approval",
  },
  { key: "can_view_salaries", label: "Salary Viewing", desc: "Read-only access to salary accounts & history" },
  {
    key: "can_manage_salaries",
    label: "Salary Account Management",
    desc: "Configure salary rates, record payments & advances",
  },
  { key: "can_create_projects", label: "Project / Order Creation", desc: "Create new customer orders" },
  { key: "can_edit_projects", label: "Project Editing", desc: "Update project statuses & remarks" },
  { key: "can_view_projects", label: "Project Viewing", desc: "View assigned & created projects" },
  { key: "can_assign_employees", label: "Employee Assignment", desc: "Assign employees to orders/projects" },
  {
    key: "can_view_attendance",
    label: "Attendance Viewing",
    desc: "View daily & monthly shift attendance records",
  },
  {
    key: "can_mark_attendance",
    label: "Shift Attendance Marking",
    desc: "Mark employee shifts (1, 1.5, 2, 2.5, 3) & sync daily wages",
  },
  { key: "can_access_reports", label: "Report Access", desc: "View & export permitted reports" },
];

export function ManagersPage() {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [editingManager, setEditingManager] = useState<ManagerWithPermissions | null>(null);
  const [permManager, setPermManager] = useState<ManagerWithPermissions | null>(null);
  const [inspectManager, setInspectManager] = useState<ManagerWithPermissions | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ManagerWithPermissions | null>(null);
  const [pwdTarget, setPwdTarget] = useState<ManagerWithPermissions | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editJoining, setEditJoining] = useState("");

  const { data: managers = [], isLoading } = useQuery({
    queryKey: ["managers"],
    queryFn: listManagers,
  });

  const { data: managerDetails } = useQuery({
    queryKey: ["manager-details", inspectManager?.id],
    queryFn: () => fetchManagerDetails(inspectManager!.id),
    enabled: Boolean(inspectManager?.id),
  });

  const form = useForm<CreateManagerForm>({
    resolver: zodResolver(createManagerSchema),
    defaultValues: {
      full_name: "",
      email: "",
      phone: "",
      joining_date: new Date().toISOString().slice(0, 10),
      password: "",
    },
  });

  const createMutation = useMutation({
    mutationFn: createManagerAccount,
    onSuccess: () => {
      toast.success("Manager account created with restrictive default permissions.");
      queryClient.invalidateQueries({ queryKey: ["managers"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      form.reset();
      setCreateOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to create manager"),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "active" | "inactive" }) =>
      setManagerAccountStatus(id, status),
    onSuccess: () => {
      toast.success("Manager status updated.");
      queryClient.invalidateQueries({ queryKey: ["managers"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to update status"),
  });

  const permMutation = useMutation({
    mutationFn: ({
      managerId,
      perms,
    }: {
      managerId: string;
      perms: Partial<Omit<ManagerPermissions, "manager_id" | "updated_at">>;
    }) => updateManagerPermissions(managerId, perms),
    onSuccess: () => {
      toast.success("Manager permissions updated.");
      queryClient.invalidateQueries({ queryKey: ["managers"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Permission update failed"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteManagerAccount(id),
    onSuccess: (res) => {
      toast.success(res.message || "Manager account removed.");
      queryClient.invalidateQueries({ queryKey: ["managers"] });
      setDeleteTarget(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Delete failed"),
  });

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingManager) return;
    try {
      await updateManagerProfile(editingManager.id, {
        full_name: editName,
        phone: editPhone,
        joining_date: editJoining,
      });
      toast.success("Manager details updated.");
      queryClient.invalidateQueries({ queryKey: ["managers"] });
      setEditingManager(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update manager");
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwdTarget || newPassword.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }
    try {
      await resetManagerPassword(pwdTarget.id, newPassword);
      toast.success("Manager password updated.");
      setNewPassword("");
      setPwdTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Password reset failed");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Manager Management</h1>
          <p className="text-xs text-muted-foreground">
            Create manager logins, manage account status, and configure strict module permissions.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Manager Account
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Company Managers ({managers.length})</CardTitle>
          <CardDescription>New manager accounts start with all permissions disabled by default.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="py-8 text-center text-xs text-muted-foreground">Loading managers...</p>
          ) : managers.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="No managers created yet"
              description="Provision individual manager logins with customized access permissions."
              action={
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus className="h-4 w-4" /> Create First Manager
                </Button>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Manager ID</TableHead>
                  <TableHead>Name & Contact</TableHead>
                  <TableHead>Joining Date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Enabled Permissions</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {managers.map((m) => {
                  const perms = m.manager_permissions;
                  const count = perms
                    ? PERMISSION_FLAGS.filter((f) => Boolean(perms[f.key])).length
                    : 0;

                  return (
                    <TableRow key={m.id}>
                      <TableCell className="font-mono text-xs">{m.manager_code || "—"}</TableCell>
                      <TableCell>
                        <p className="font-medium text-foreground">{m.full_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {m.email} {m.phone ? `• ${m.phone}` : ""}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs">{formatDate(m.joining_date)}</TableCell>
                      <TableCell>
                        <Badge variant={m.status === "active" ? "success" : "destructive"}>
                          {m.status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setPermManager(m)}
                        >
                          <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                          {count} / {PERMISSION_FLAGS.length} Granted
                        </Button>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingManager(m);
                              setEditName(m.full_name);
                              setEditPhone(m.phone || "");
                              setEditJoining(m.joining_date);
                            }}
                          >
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setInspectManager(m)}
                            title="Activity & Projects"
                          >
                            <Activity className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setPwdTarget(m)}
                            title="Reset Password"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              statusMutation.mutate({
                                id: m.id,
                                status: m.status === "active" ? "inactive" : "active",
                              })
                            }
                            title={m.status === "active" ? "Deactivate" : "Reactivate"}
                          >
                            {m.status === "active" ? (
                              <UserX className="h-3.5 w-3.5 text-amber-500" />
                            ) : (
                              <UserCheck className="h-3.5 w-3.5 text-emerald-500" />
                            )}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setDeleteTarget(m)}
                            title="Delete Manager"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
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

      {/* Create Manager Modal */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Manager Account</DialogTitle>
            <DialogDescription>
              Creates a secure Supabase login via server-side Edge Function. Default permissions are restrictive.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={form.handleSubmit((vals) => createMutation.mutate(vals))}
            className="space-y-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Full Name</Label>
                <Input {...form.register("full_name")} placeholder="e.g. Rajesh Kumar" />
                {form.formState.errors.full_name && (
                  <p className="text-xs text-destructive">{form.formState.errors.full_name.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Email</Label>
                <Input type="email" {...form.register("email")} placeholder="manager@asminteriors.com" />
                {form.formState.errors.email && (
                  <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Phone</Label>
                <Input {...form.register("phone")} placeholder="+91 98XXXXXXXX" />
              </div>
              <div className="space-y-1.5">
                <Label>Joining Date</Label>
                <Input type="date" {...form.register("joining_date")} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Temporary Password (min 8 chars)</Label>
              <Input type="password" {...form.register("password")} placeholder="••••••••" />
              {form.formState.errors.password && (
                <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? "Creating..." : "Create Manager"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Manager Modal */}
      <Dialog open={Boolean(editingManager)} onOpenChange={(o) => !o && setEditingManager(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Manager Details</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Full Name</Label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label>Phone</Label>
              <Input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Joining Date</Label>
              <Input
                type="date"
                value={editJoining}
                onChange={(e) => setEditJoining(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditingManager(null)}>
                Cancel
              </Button>
              <Button type="submit">Save Changes</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Configure Permissions Modal */}
      <Dialog open={Boolean(permManager)} onOpenChange={(o) => !o && setPermManager(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Permissions: {permManager?.full_name}</DialogTitle>
            <DialogDescription>
              Toggle individual capabilities. Financial accounts & lenders remain Owner-only.
            </DialogDescription>
          </DialogHeader>
          {permManager && (
            <div className="space-y-3">
              {PERMISSION_FLAGS.map((flag) => {
                const checked = Boolean(permManager.manager_permissions?.[flag.key]);
                return (
                  <div
                    key={flag.key}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
                  >
                    <div>
                      <p className="text-sm font-medium">{flag.label}</p>
                      <p className="text-xs text-muted-foreground">{flag.desc}</p>
                    </div>
                    <Switch
                      checked={checked}
                      onCheckedChange={(val) => {
                        const updated = {
                          ...(permManager.manager_permissions || {
                            manager_id: permManager.id,
                            can_view_employees: false,
                            can_submit_employee_requests: false,
                            can_view_salaries: false,
                            can_manage_salaries: false,
                            can_create_projects: false,
                            can_edit_projects: false,
                            can_view_projects: false,
                            can_assign_employees: false,
                            can_access_reports: false,
                            can_view_attendance: false,
                            can_mark_attendance: false,
                            updated_at: "",
                          }),
                          [flag.key]: val,
                        };
                        setPermManager({ ...permManager, manager_permissions: updated });
                        permMutation.mutate({
                          managerId: permManager.id,
                          perms: { [flag.key]: val },
                        });
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Inspect Manager Activity & Projects */}
      <Dialog open={Boolean(inspectManager)} onOpenChange={(o) => !o && setInspectManager(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{inspectManager?.full_name} • Projects & Activity</DialogTitle>
            <DialogDescription>{inspectManager?.email}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Assigned Projects
              </h4>
              <div className="space-y-2">
                {(managerDetails?.projects ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground">No projects assigned.</p>
                ) : (
                  managerDetails?.projects.map((p: any) => (
                    <div key={p.id} className="rounded-md border border-border p-2.5 text-xs">
                      <p className="font-semibold">
                        {p.order_code} • {p.project_name}
                      </p>
                      <p className="text-muted-foreground">{p.current_status}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Recent Activity
              </h4>
              <div className="space-y-2">
                {(managerDetails?.activity ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground">No activity recorded.</p>
                ) : (
                  managerDetails?.activity.map((a: any) => (
                    <div key={a.id} className="rounded-md border border-border p-2.5 text-xs">
                      <p className="font-medium">{a.action.replace(/_/g, " ")}</p>
                      <p className="text-muted-foreground">{formatDateTime(a.created_at)}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reset Manager Password */}
      <Dialog open={Boolean(pwdTarget)} onOpenChange={(o) => !o && setPwdTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reset Password • {pwdTarget?.full_name}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div className="space-y-1.5">
              <Label>New Password (min 8 characters)</Label>
              <Input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPwdTarget(null)}>
                Cancel
              </Button>
              <Button type="submit">Update Password</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete Manager Account?"
        description={`If ${deleteTarget?.full_name} has linked project history, the account will be safely deactivated to preserve audit records; otherwise it will be deleted.`}
        confirmLabel="Confirm Delete"
        destructive
        loading={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      />
    </div>
  );
}
