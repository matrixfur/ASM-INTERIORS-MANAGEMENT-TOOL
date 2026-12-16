import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Briefcase, CheckCircle2, FolderKanban } from "lucide-react";
import { StatCard } from "@/components/charts/StatCard";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchManagerDashboardData } from "@/services/dashboardService";
import { useAuthStore } from "@/stores/authStore";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils";

export function ManagerDashboardPage() {
  const { profile, permissions } = useAuthStore();

  const { data, isLoading } = useQuery({
    queryKey: ["manager-dashboard", profile?.id],
    queryFn: () => fetchManagerDashboardData(profile!.id),
    enabled: Boolean(profile?.id),
  });

  const permissionLabels = [
    permissions?.can_view_employees && "View Employees",
    permissions?.can_submit_employee_requests && "Employee Requests",
    permissions?.can_view_salaries && "View Salaries",
    permissions?.can_manage_salaries && "Manage Salaries",
    permissions?.can_create_projects && "Create Orders",
    permissions?.can_edit_projects && "Update Projects",
    permissions?.can_view_projects && "View Projects",
    permissions?.can_assign_employees && "Assign Employees",
    permissions?.can_view_attendance && "View Attendance",
    permissions?.can_mark_attendance && "Mark Shift Attendance",
    permissions?.can_access_reports && "Access Reports",
  ].filter(Boolean) as string[];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Welcome, {profile?.full_name}
        </h1>
        <p className="text-xs text-muted-foreground">
          ASM INTERIORS Manager Workspace • {profile?.manager_code || "Manager"}
        </p>
      </div>

      <Card className="rounded-2xl">
        <CardContent className="flex flex-wrap items-center gap-2 p-4">
          <span className="mr-1 text-xs font-semibold text-muted-foreground">
            Active Permissions:
          </span>
          {permissionLabels.length === 0 ? (
            <Badge variant="warning">Restricted (No module permissions granted yet)</Badge>
          ) : (
            permissionLabels.map((label) => (
              <Badge key={label} variant="default">
                {label}
              </Badge>
            ))
          )}
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            featured
            label="Assigned Projects"
            value={data?.kpis.totalAssignedProjects ?? 0}
            icon={FolderKanban}
          />
          <StatCard
            label="Active Projects"
            value={data?.kpis.activeProjects ?? 0}
            icon={Briefcase}
            tone="gold"
          />
          <StatCard
            label="Completed Projects"
            value={data?.kpis.completedProjects ?? 0}
            icon={CheckCircle2}
            tone="success"
          />
          <StatCard
            label="Delayed Projects"
            value={data?.kpis.delayedProjects ?? 0}
            icon={AlertCircle}
            tone={(data?.kpis.delayedProjects ?? 0) > 0 ? "danger" : "default"}
          />
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>Assigned Projects & Orders</CardTitle>
            <CardDescription>Projects you manage or created</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {(data?.recentProjects ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                No projects assigned yet.
              </p>
            ) : (
              data?.recentProjects.map((proj: any) => (
                <div
                  key={proj.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {proj.order_code} • {proj.project_name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {proj.customer?.full_name || "Customer"} • Due{" "}
                      {formatDate(proj.expected_completion_date)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <Badge>{proj.current_status}</Badge>
                    <p className="mt-1 text-xs">{formatCurrency(proj.budget)}</p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle>My Employee Requests & Updates</CardTitle>
            <CardDescription>Approval status & recent project activity</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {(data?.myRequests ?? []).map((req: any) => (
              <div
                key={req.id}
                className="flex items-center justify-between rounded-xl border border-border p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {req.employee_name} ({req.request_type})
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(req.created_at)}
                    {req.rejection_remarks ? ` • Note: ${req.rejection_remarks}` : ""}
                  </p>
                </div>
                <Badge
                  variant={
                    req.status === "approved"
                      ? "success"
                      : req.status === "rejected"
                      ? "destructive"
                      : "warning"
                  }
                >
                  {req.status}
                </Badge>
              </div>
            ))}

            {(data?.myRequests ?? []).length === 0 && (
              <p className="py-6 text-center text-xs text-muted-foreground">
                No employee requests submitted yet.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
