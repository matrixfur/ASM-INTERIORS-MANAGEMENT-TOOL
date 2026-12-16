import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, FolderKanban, History, Plus, RefreshCw } from "lucide-react";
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
import { formatDate, formatDateTime } from "@/lib/utils";
import { uploadAttachment } from "@/services/notificationService";
import {
  createProjectStage,
  listProjects,
  listProjectStages,
  listProjectUpdates,
  updateProjectStatus,
} from "@/services/projectService";
import { useAuthStore } from "@/stores/authStore";
import type { Project } from "@/types/database";

export function ProjectsPage() {
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { profile, hasPermission } = useAuthStore();
  const isOwner = profile?.role === "owner";
  const canEdit = isOwner || hasPermission("can_edit_projects");

  const [search, setSearch] = useState(searchParams.get("q") || "");
  const [statusFilter, setStatusFilter] = useState("all");
  const [completionFilter, setCompletionFilter] = useState<"all" | "active" | "completed" | "delayed">("all");
  const [managerFilter, setManagerFilter] = useState("all");

  const [updateTarget, setUpdateTarget] = useState<Project | null>(null);
  const [newStatus, setNewStatus] = useState("");
  const [remarks, setRemarks] = useState("");
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);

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

  const { data: timelineUpdates = [] } = useQuery({
    queryKey: ["project-updates", timelineProject?.id],
    queryFn: () => listProjectUpdates(timelineProject?.id),
    enabled: Boolean(timelineProject?.id),
  });

  const managerOptions = useMemo(() => {
    const map = new Map<string, string>();
    projects.forEach((p) => {
      if (p.assigned_manager_id && p.assigned_manager?.full_name) {
        map.set(p.assigned_manager_id, p.assigned_manager.full_name);
      }
    });
    return Array.from(map.entries());
  }, [projects]);

  const todayStr = new Date().toISOString().slice(0, 10);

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
      if (!q) return true;
      return (
        p.order_code.toLowerCase().includes(q) ||
        p.project_name.toLowerCase().includes(q) ||
        (p.customer?.full_name || "").toLowerCase().includes(q)
      );
    });
  }, [projects, search, statusFilter, managerFilter, completionFilter, todayStr]);

  const statusMutation = useMutation({
    mutationFn: async () => {
      if (!updateTarget || !newStatus) throw new Error("Select a status");
      const urls: string[] = [];
      if (attachmentFile) {
        const uploaded = await uploadAttachment(attachmentFile, `projects/${updateTarget.id}`);
        urls.push(uploaded);
      }
      return updateProjectStatus(updateTarget.id, newStatus, remarks, urls);
    },
    onSuccess: () => {
      toast.success("Project status updated and synced in real time.");
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["project-updates"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["manager-dashboard"] });
      setUpdateTarget(null);
      setRemarks("");
      setAttachmentFile(null);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Status update failed"),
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Project Tracking & Live Pipeline</h1>
          <p className="text-xs text-muted-foreground">
            Real-time stage progression synced directly to Owner dashboards via Supabase Realtime.
          </p>
        </div>

        {isOwner && (
          <Button variant="outline" onClick={() => setStageDialogOpen(true)}>
            <Plus className="h-4 w-4" />
            Configure Status Stage
          </Button>
        )}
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
          <Select value={completionFilter} onValueChange={(v) => setCompletionFilter(v as any)}>
            <SelectTrigger>
              <SelectValue placeholder="Completion Filter" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Projects</SelectItem>
              <SelectItem value="active">Active / Ongoing</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="delayed">Delayed</SelectItem>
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
          description="Create an order or adjust your filters to inspect project progress."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((proj) => {
            const isDelayed =
              proj.current_status !== "Completed" &&
              Boolean(proj.expected_completion_date && proj.expected_completion_date < todayStr);
            const stageIdx = stages.findIndex((s) => s.name === proj.current_status);
            const progressPct =
              stages.length > 0 && stageIdx >= 0
                ? Math.round(((stageIdx + 1) / stages.length) * 100)
                : 0;

            return (
              <Card key={proj.id} className="flex flex-col justify-between">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs text-primary">{proj.order_code}</span>
                      <CardTitle className="mt-0.5 text-base">{proj.project_name}</CardTitle>
                    </div>
                    <Badge
                      variant={
                        proj.current_status === "Completed"
                          ? "success"
                          : isDelayed
                          ? "destructive"
                          : "default"
                      }
                    >
                      {isDelayed ? "Delayed" : proj.current_status}
                    </Badge>
                  </div>
                  <CardDescription>
                    Customer: {proj.customer?.full_name || "—"} • Manager:{" "}
                    {proj.assigned_manager?.full_name || "Unassigned"}
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] text-muted-foreground">
                      <span>Stage: {proj.current_status}</span>
                      <span>{progressPct}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full bg-primary transition-all"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      Due {formatDate(proj.expected_completion_date)}
                    </span>
                    <span>{(proj.project_employees ?? []).length} team assigned</span>
                  </div>

                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      onClick={() => setTimelineProject(proj)}
                    >
                      <History className="h-3.5 w-3.5" />
                      Timeline
                    </Button>
                    {canEdit && (
                      <Button
                        size="sm"
                        className="flex-1"
                        onClick={() => {
                          setUpdateTarget(proj);
                          setNewStatus(proj.current_status);
                          setRemarks("");
                          setAttachmentFile(null);
                        }}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Update Status
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Update Project Status Modal */}
      <Dialog open={Boolean(updateTarget)} onOpenChange={(o) => !o && setUpdateTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update Status • {updateTarget?.order_code}</DialogTitle>
            <DialogDescription>{updateTarget?.project_name}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>New Stage</Label>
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
              <Label>Progress Remarks</Label>
              <Textarea
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Site inspection notes, material status, finishing remarks..."
              />
            </div>
            <div className="space-y-1.5">
              <Label>Optional Attachment (Photo / Document)</Label>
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
            <Button onClick={() => statusMutation.mutate()} disabled={statusMutation.isPending}>
              {statusMutation.isPending ? "Saving..." : "Save & Notify Owner"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Project Activity Timeline */}
      <Dialog open={Boolean(timelineProject)} onOpenChange={(o) => !o && setTimelineProject(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Activity Timeline • {timelineProject?.order_code}
            </DialogTitle>
            <DialogDescription>{timelineProject?.project_name}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
            {timelineUpdates.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No updates logged yet.</p>
            ) : (
              timelineUpdates.map((upd) => (
                <div key={upd.id} className="rounded-lg border border-border p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      {upd.previous_status ? `${upd.previous_status} → ` : ""}
                      {upd.new_status}
                    </span>
                    <span className="text-muted-foreground">{formatDateTime(upd.created_at)}</span>
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    Updated by {upd.updater?.full_name || "User"} ({upd.updater?.role || "staff"})
                  </p>
                  {upd.remarks && <p className="mt-1.5 text-foreground">{upd.remarks}</p>}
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
            <DialogTitle>Add Project Workflow Stage</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Label>Stage Name</Label>
            <Input
              value={newStageName}
              onChange={(e) => setNewStageName(e.target.value)}
              placeholder="e.g. Client Quality Walkthrough"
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
