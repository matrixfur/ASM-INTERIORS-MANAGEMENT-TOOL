import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardEdit,
  Clock,
  FolderKanban,
  History,
  Paperclip,
  Plus,
  RefreshCw,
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
import { Textarea } from "@/components/ui/textarea";
import { orderProjectSchema } from "@/lib/validations";
import { formatDate, formatDateTime } from "@/lib/utils";
import { listManagers } from "@/services/managerService";
import { uploadAttachment } from "@/services/notificationService";
import {
  createOrderProject,
  createProjectStage,
  listProjects,
  listProjectStages,
  listProjectUpdates,
  updateOrderProject,
  updateProjectStatus,
} from "@/services/projectService";
import { useAuthStore } from "@/stores/authStore";
import type { Project } from "@/types/database";
import type { z } from "zod";

type OrderForm = z.infer<typeof orderProjectSchema>;

export function ProjectsPage() {
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { profile, hasPermission } = useAuthStore();
  const isOwner = profile?.role === "owner";
  const canCreate = isOwner || hasPermission("can_create_projects");
  const canEdit = isOwner || hasPermission("can_edit_projects");

  const todayStr = format(new Date(), "yyyy-MM-dd");

  const [search, setSearch] = useState(searchParams.get("q") || "");
  const [statusFilter, setStatusFilter] = useState("all");
  const [completionFilter, setCompletionFilter] = useState<
    "all" | "active" | "completed" | "delayed" | "missing_today"
  >("all");
  const [managerFilter, setManagerFilter] = useState("all");

  // New / Edit project (with deadline)
  const [createOpen, setCreateOpen] = useState(false);
  const [editingProj, setEditingProj] = useState<Project | null>(null);

  // Daily progress & stage update modal
  const [updateTarget, setUpdateTarget] = useState<Project | null>(null);
  const [newStatus, setNewStatus] = useState("");
  const [progressDate, setProgressDate] = useState(todayStr);
  const [progressPercent, setProgressPercent] = useState(0);
  const [editDeadlineInUpdate, setEditDeadlineInUpdate] = useState("");
  const [remarks, setRemarks] = useState("");
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);

  // Activity timeline & stage config
  const [timelineProject, setTimelineProject] = useState<Project | null>(null);
  const [stageDialogOpen, setStageDialogOpen] = useState(false);
  const [newStageName, setNewStageName] = useState("");

  const { data: projects = [], isLoading } = useQuery({
    queryKey: ["projects"],
    queryFn: listProjects,
  });

  const { data: stages = [] } = useQuery({
    queryKey: ["project-stages"],
    queryFn: listProjectStages,
  });

  const { data: recentUpdates = [] } = useQuery({
    queryKey: ["project-updates", "all"],
    queryFn: () => listProjectUpdates(),
  });

  const { data: timelineUpdates = [] } = useQuery({
    queryKey: ["project-updates", timelineProject?.id],
    queryFn: () => listProjectUpdates(timelineProject?.id),
    enabled: Boolean(timelineProject?.id),
  });

  const { data: managers = [] } = useQuery({
    queryKey: ["managers"],
    queryFn: listManagers,
    enabled: isOwner,
  });

  const updatedTodayIds = useMemo(() => {
    const ids = new Set<string>();
    for (const upd of recentUpdates) {
      const updDate = upd.progress_date || upd.created_at.slice(0, 10);
      if (updDate === todayStr) {
        ids.add(upd.project_id);
      }
    }
    return ids;
  }, [recentUpdates, todayStr]);

  const latestUpdateByProject = useMemo(() => {
    const map = new Map<string, typeof recentUpdates[number]>();
    for (const upd of recentUpdates) {
      if (!map.has(upd.project_id)) {
        map.set(upd.project_id, upd);
      }
    }
    return map;
  }, [recentUpdates]);

  const managerOptions = useMemo(() => {
    const map = new Map<string, string>();
    projects.forEach((p) => {
      if (p.assigned_manager_id && p.assigned_manager?.full_name) {
        map.set(p.assigned_manager_id, p.assigned_manager.full_name);
      }
    });
    return Array.from(map.entries());
  }, [projects]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== "all" && p.current_status !== statusFilter) return false;
      if (managerFilter !== "all" && p.assigned_manager_id !== managerFilter) return false;
      if (completionFilter === "active" && p.current_status === "Completed") return false;
      if (completionFilter === "completed" && p.current_status !== "Completed") return false;
      if (
        completionFilter === "delayed" &&
        !(
          p.current_status !== "Completed" &&
          p.expected_completion_date &&
          p.expected_completion_date < todayStr
        )
      ) {
        return false;
      }
      if (
        completionFilter === "missing_today" &&
        (p.current_status === "Completed" || updatedTodayIds.has(p.id))
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.order_code.toLowerCase().includes(q) ||
        p.project_name.toLowerCase().includes(q) ||
        (p.customer?.full_name || "").toLowerCase().includes(q)
      );
    });
  }, [
    projects,
    search,
    statusFilter,
    managerFilter,
    completionFilter,
    todayStr,
    updatedTodayIds,
  ]);

  const form = useForm<OrderForm>({
    resolver: zodResolver(orderProjectSchema),
    defaultValues: {
      customer_name: "",
      customer_phone: "",
      customer_email: "",
      customer_address: "",
      project_name: "",
      description: "",
      order_date: todayStr,
      start_date: todayStr,
      expected_completion_date: "",
      duration_days: 30,
      budget: 0,
      assigned_manager_id: "",
      remarks: "",
    },
  });

  const invalidateProjectQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["projects"] });
    queryClient.invalidateQueries({ queryKey: ["project-updates"] });
    queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
    queryClient.invalidateQueries({ queryKey: ["manager-dashboard"] });
  };

  const saveProjectMutation = useMutation({
    mutationFn: async (vals: OrderForm) => {
      if (editingProj) {
        return updateOrderProject(editingProj.id, {
          project_name: vals.project_name,
          description: vals.description || null,
          start_date: vals.start_date || null,
          expected_completion_date: vals.expected_completion_date,
          duration_days: vals.duration_days ?? null,
          budget: vals.budget,
          assigned_manager_id: isOwner ? vals.assigned_manager_id || undefined : undefined,
          remarks: vals.remarks || null,
        });
      }
      return createOrderProject(
        {
          ...vals,
          assigned_manager_id: isOwner ? vals.assigned_manager_id || profile!.id : profile!.id,
        },
        profile!.id,
        profile!.full_name
      );
    },
    onSuccess: () => {
      toast.success(
        editingProj
          ? "Project details & deadline updated."
          : "Interior project created with deadline."
      );
      invalidateProjectQueries();
      setCreateOpen(false);
      setEditingProj(null);
      form.reset();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to save project"),
  });

  const statusMutation = useMutation({
    mutationFn: async () => {
      if (!updateTarget || !newStatus) throw new Error("Select a stage");
      const urls: string[] = [];
      if (attachmentFile) {
        const uploaded = await uploadAttachment(attachmentFile, `projects/${updateTarget.id}`);
        urls.push(uploaded);
      }
      return updateProjectStatus(updateTarget.id, newStatus, remarks, urls, {
        progress_date: progressDate || todayStr,
        progress_percent: progressPercent,
        expected_completion_date: editDeadlineInUpdate || null,
      });
    },
    onSuccess: () => {
      toast.success("Daily progress saved and synced in real time.");
      invalidateProjectQueries();
      setUpdateTarget(null);
      setRemarks("");
      setAttachmentFile(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Progress update failed"),
  });

  const addStageMutation = useMutation({
    mutationFn: () => createProjectStage(newStageName, stages.length + 1, false),
    onSuccess: () => {
      toast.success("Custom workflow stage added.");
      queryClient.invalidateQueries({ queryKey: ["project-stages"] });
      setNewStageName("");
      setStageDialogOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to add stage"),
  });

  const openNewProject = () => {
    setEditingProj(null);
    form.reset({
      customer_name: "",
      customer_phone: "",
      customer_email: "",
      customer_address: "",
      project_name: "",
      description: "",
      order_date: todayStr,
      start_date: todayStr,
      expected_completion_date: "",
      duration_days: 30,
      budget: 0,
      assigned_manager_id: "",
      remarks: "",
    });
    setCreateOpen(true);
  };

  const openEditProject = (proj: Project) => {
    setCreateOpen(false);
    setEditingProj(proj);
    form.reset({
      customer_name: proj.customer?.full_name || "Customer",
      customer_phone: proj.customer?.phone || "0000000",
      customer_email: proj.customer?.email || "",
      customer_address: proj.customer?.address || "",
      project_name: proj.project_name,
      description: proj.description || "",
      order_date: proj.order_date,
      start_date: proj.start_date || "",
      expected_completion_date: proj.expected_completion_date || todayStr,
      duration_days: proj.duration_days ?? 0,
      budget: Number(proj.budget || 0),
      assigned_manager_id: proj.assigned_manager_id || "",
      remarks: proj.remarks || "",
    });
  };

  const openDailyUpdateModal = (proj: Project) => {
    const stageIdx = stages.findIndex((s) => s.name === proj.current_status);
    const stagePct =
      stages.length > 0 && stageIdx >= 0
        ? Math.round(((stageIdx + 1) / stages.length) * 100)
        : 0;
    setUpdateTarget(proj);
    setNewStatus(proj.current_status);
    setProgressDate(todayStr);
    setProgressPercent(
      typeof proj.progress_percent === "number" && proj.progress_percent > 0
        ? proj.progress_percent
        : stagePct
    );
    setEditDeadlineInUpdate(proj.expected_completion_date || "");
    setRemarks("");
    setAttachmentFile(null);
  };

  const activeProjectsCount = projects.filter((p) => p.current_status !== "Completed").length;
  const updatedTodayCount = projects.filter(
    (p) => p.current_status !== "Completed" && updatedTodayIds.has(p.id)
  ).length;
  const overdueCount = projects.filter(
    (p) =>
      p.current_status !== "Completed" &&
      Boolean(p.expected_completion_date && p.expected_completion_date < todayStr)
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Interior Project Management</h1>
          <p className="text-xs text-muted-foreground">
            Add projects with deadlines and log daily site progress updates across design, carpentry, finishing, and handover.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {isOwner && (
            <Button variant="outline" onClick={() => setStageDialogOpen(true)}>
              <Plus className="h-4 w-4" />
              Configure Stage
            </Button>
          )}
          {canCreate && (
            <Button onClick={openNewProject}>
              <Plus className="h-4 w-4" />
              Add Interior Project
            </Button>
          )}
        </div>
      </div>

      {/* Quick KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Active Interior Projects</CardDescription>
            <CardTitle className="text-2xl">{activeProjectsCount}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Daily Progress Logged Today</CardDescription>
            <CardTitle className="text-2xl text-emerald-500">
              {updatedTodayCount} / {activeProjectsCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Past Deadline (Overdue)</CardDescription>
            <CardTitle className={`text-2xl ${overdueCount > 0 ? "text-rose-500" : ""}`}>
              {overdueCount}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order, project, customer..."
          />
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger>
              <SelectValue placeholder="All Stages" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Stages</SelectItem>
              {stages.map((s) => (
                <SelectItem key={s.id} value={s.name}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={completionFilter}
            onValueChange={(v) => setCompletionFilter(v as typeof completionFilter)}
          >
            <SelectTrigger>
              <SelectValue placeholder="Progress Filter" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Projects</SelectItem>
              <SelectItem value="active">Active / Ongoing</SelectItem>
              <SelectItem value="missing_today">Needs Daily Update Today</SelectItem>
              <SelectItem value="delayed">Overdue / Past Deadline</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
            </SelectContent>
          </Select>
          {isOwner && (
            <Select value={managerFilter} onValueChange={setManagerFilter}>
              <SelectTrigger>
                <SelectValue placeholder="All Managers" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Managers</SelectItem>
                {managerOptions.map(([id, name]) => (
                  <SelectItem key={id} value={id}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </CardContent>
      </Card>

      {isLoading ? (
        <p className="py-8 text-center text-xs text-muted-foreground">Loading projects...</p>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No projects match filters"
          description="Add a new interior project with a deadline or adjust your filters."
          action={
            canCreate ? (
              <Button onClick={openNewProject}>
                <Plus className="h-4 w-4" />
                Add Interior Project
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((proj) => {
            const isCompleted = proj.current_status === "Completed";
            const deadline = proj.expected_completion_date;
            const daysDiff = deadline
              ? differenceInCalendarDays(parseISO(deadline), parseISO(todayStr))
              : null;
            const isDelayed = !isCompleted && daysDiff !== null && daysDiff < 0;
            const isDueSoon = !isCompleted && daysDiff !== null && daysDiff >= 0 && daysDiff <= 3;

            const stageIdx = stages.findIndex((s) => s.name === proj.current_status);
            const stagePct =
              stages.length > 0 && stageIdx >= 0
                ? Math.round(((stageIdx + 1) / stages.length) * 100)
                : 0;
            const progressPct =
              typeof proj.progress_percent === "number" && proj.progress_percent > 0
                ? proj.progress_percent
                : stagePct;

            const hasTodayUpdate = updatedTodayIds.has(proj.id);
            const latestUpd = latestUpdateByProject.get(proj.id);

            return (
              <Card key={proj.id} className="flex flex-col justify-between">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-xs text-primary">{proj.order_code}</span>
                      <CardTitle className="mt-0.5 truncate text-base">
                        {proj.project_name}
                      </CardTitle>
                    </div>
                    <Badge
                      variant={
                        isCompleted ? "success" : isDelayed ? "destructive" : "default"
                      }
                    >
                      {isDelayed ? "Overdue" : proj.current_status}
                    </Badge>
                  </div>
                  <CardDescription>
                    Client: {proj.customer?.full_name || "—"} • Manager:{" "}
                    {proj.assigned_manager?.full_name || "Owner"}
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-4">
                  {/* Deadline Banner */}
                  <div
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                      isCompleted
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : isDelayed
                        ? "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                        : isDueSoon
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                        : "border-border bg-muted/40 text-muted-foreground"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 font-medium">
                      <CalendarClock className="h-3.5 w-3.5" />
                      Deadline: {deadline ? formatDate(deadline) : "Not set"}
                    </span>
                    <span className="font-semibold">
                      {isCompleted
                        ? "Handed Over"
                        : daysDiff === null
                        ? "—"
                        : daysDiff < 0
                        ? `${Math.abs(daysDiff)}d overdue`
                        : daysDiff === 0
                        ? "Due Today"
                        : `${daysDiff}d left`}
                    </span>
                  </div>

                  {/* Progress Bar */}
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Stage: {proj.current_status}</span>
                      <span className="font-semibold text-foreground">{progressPct}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={`h-full transition-all ${
                          isCompleted
                            ? "bg-emerald-500"
                            : isDelayed
                            ? "bg-rose-500"
                            : "bg-primary"
                        }`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>

                  {/* Daily Progress Status */}
                  <div className="rounded-lg border border-border/70 bg-muted/20 p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      {isCompleted ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-500">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Completed
                        </span>
                      ) : hasTodayUpdate ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-500">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Daily update logged today
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-amber-500">
                          <AlertTriangle className="h-3.5 w-3.5" /> Needs daily progress today
                        </span>
                      )}
                      {latestUpd && (
                        <span className="text-[10px] text-muted-foreground">
                          {formatDate(latestUpd.progress_date || latestUpd.created_at.slice(0, 10))}
                        </span>
                      )}
                    </div>
                    {latestUpd?.remarks && (
                      <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                        &ldquo;{latestUpd.remarks}&rdquo;
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setTimelineProject(proj)}
                    >
                      <History className="h-3.5 w-3.5" />
                      Timeline
                    </Button>
                    {canEdit && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEditProject(proj)}
                          title="Edit project & deadline"
                        >
                          <ClipboardEdit className="h-3.5 w-3.5" />
                          Deadline
                        </Button>
                        <Button
                          size="sm"
                          className="flex-1"
                          onClick={() => openDailyUpdateModal(proj)}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Daily Progress
                        </Button>
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add / Edit Interior Project Modal */}
      <Dialog
        open={createOpen || Boolean(editingProj)}
        onOpenChange={(o) => {
          if (!o) {
            setCreateOpen(false);
            setEditingProj(null);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {editingProj
                ? `Edit Project & Deadline • ${editingProj.order_code}`
                : "Add Interior Project"}
            </DialogTitle>
            <DialogDescription>
              Set customer details, interior scope, manager assignment, and project deadline.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={form.handleSubmit((vals) => saveProjectMutation.mutate(vals))}
            className="space-y-4"
          >
            {!editingProj && (
              <div className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Client Name *</Label>
                  <Input placeholder="e.g. Anand Krishnan" {...form.register("customer_name")} />
                  {form.formState.errors.customer_name && (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.customer_name.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label>Client Phone *</Label>
                  <Input placeholder="+91 98765 43210" {...form.register("customer_phone")} />
                  {form.formState.errors.customer_phone && (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.customer_phone.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Site Address (Optional)</Label>
                  <Input placeholder="Pollachi / Coimbatore site location..." {...form.register("customer_address")} />
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Project Name *</Label>
                <Input
                  placeholder="e.g. 3BHK Villa Modular Kitchen & Wardrobes"
                  {...form.register("project_name")}
                />
                {form.formState.errors.project_name && (
                  <p className="text-xs text-destructive">
                    {form.formState.errors.project_name.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>Start Date</Label>
                <Input type="date" {...form.register("start_date")} />
              </div>

              <div className="space-y-1.5">
                <Label>Project Deadline *</Label>
                <Input type="date" {...form.register("expected_completion_date")} />
                {form.formState.errors.expected_completion_date && (
                  <p className="text-xs text-destructive">
                    {form.formState.errors.expected_completion_date.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>Project Budget (₹)</Label>
                <Input type="number" step="0.01" {...form.register("budget")} />
              </div>

              {isOwner && (
                <div className="space-y-1.5">
                  <Label>Assign Manager</Label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    {...form.register("assigned_manager_id")}
                  >
                    <option value="">Owner Managed</option>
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
              <Label>Interior Work Scope / Notes</Label>
              <Textarea rows={2} placeholder="Rooms, finishes, special instructions..." {...form.register("description")} />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setCreateOpen(false);
                  setEditingProj(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saveProjectMutation.isPending}>
                {saveProjectMutation.isPending
                  ? "Saving..."
                  : editingProj
                  ? "Save Changes"
                  : "Create Project"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Daily Progress & Stage Update Modal */}
      <Dialog open={Boolean(updateTarget)} onOpenChange={(o) => !o && setUpdateTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Daily Progress • {updateTarget?.order_code}</DialogTitle>
            <DialogDescription>{updateTarget?.project_name}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Progress Date</Label>
                <Input
                  type="date"
                  value={progressDate}
                  onChange={(e) => setProgressDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Deadline</Label>
                <Input
                  type="date"
                  value={editDeadlineInUpdate}
                  onChange={(e) => setEditDeadlineInUpdate(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Interior Work Stage</Label>
              <Select value={newStatus} onValueChange={setNewStatus}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {stages.map((s) => (
                    <SelectItem key={s.id} value={s.name}>
                      {s.sort_order}. {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>Completion Progress (%)</Label>
                <span className="text-xs font-bold text-primary">{progressPercent}%</span>
              </div>
              <Input
                type="range"
                min={0}
                max={100}
                step={5}
                value={progressPercent}
                onChange={(e) => setProgressPercent(Number(e.target.value))}
              />
              <div className="flex gap-1.5">
                {[25, 50, 75, 90, 100].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setProgressPercent(pct)}
                    className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                      progressPercent === pct
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Today&apos;s Work Done / Site Notes *</Label>
              <Textarea
                rows={3}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="e.g. Modular kitchen base cabinets installed, false ceiling framing 80% done..."
              />
            </div>

            <div className="space-y-1.5">
              <Label>Site Photo / Drawing (Optional)</Label>
              <Input
                type="file"
                onChange={(e) => setAttachmentFile(e.target.files?.[0] || null)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUpdateTarget(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => statusMutation.mutate()}
              disabled={!remarks.trim() || statusMutation.isPending}
            >
              {statusMutation.isPending ? "Saving..." : "Save Daily Progress"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Project Daily Progress Timeline */}
      <Dialog open={Boolean(timelineProject)} onOpenChange={(o) => !o && setTimelineProject(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Daily Progress Log • {timelineProject?.order_code}</DialogTitle>
            <DialogDescription>
              {timelineProject?.project_name} • Deadline:{" "}
              {timelineProject?.expected_completion_date
                ? formatDate(timelineProject.expected_completion_date)
                : "Not set"}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
            {timelineUpdates.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                No daily progress updates logged yet.
              </p>
            ) : (
              timelineUpdates.map((upd) => (
                <div key={upd.id} className="rounded-lg border border-border p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      {upd.previous_status ? `${upd.previous_status} → ` : ""}
                      {upd.new_status}
                      {typeof upd.progress_percent === "number" ? ` (${upd.progress_percent}%)` : ""}
                    </span>
                    <span className="text-muted-foreground">
                      <Clock className="mr-1 inline h-3 w-3" />
                      {formatDate(upd.progress_date || upd.created_at.slice(0, 10))} •{" "}
                      {formatDateTime(upd.created_at)}
                    </span>
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    Updated by {upd.updater?.full_name || "User"} ({upd.updater?.role || "staff"})
                  </p>
                  {upd.remarks && <p className="mt-1.5 text-foreground">{upd.remarks}</p>}
                  {upd.attachment_urls?.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {upd.attachment_urls.map((url, idx) => (
                        <a
                          key={url}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[11px] text-primary hover:underline"
                        >
                          <Paperclip className="h-3 w-3" />
                          Site Photo {idx + 1}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Owner: Add Custom Stage */}
      <Dialog open={stageDialogOpen} onOpenChange={setStageDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Add Interior Workflow Stage</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Label>Stage Name</Label>
            <Input
              value={newStageName}
              onChange={(e) => setNewStageName(e.target.value)}
              placeholder="e.g. Carpentry & Laminates"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStageDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => addStageMutation.mutate()}
              disabled={!newStageName.trim() || addStageMutation.isPending}
            >
              Add Stage
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
