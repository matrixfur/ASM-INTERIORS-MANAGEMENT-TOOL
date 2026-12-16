import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Plus, Trash2, UserCheck, X } from "lucide-react";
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
import {
  employeeAdditionRequestSchema,
  employeeDeletionRequestSchema,
} from "@/lib/validations";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import {
  listEmployeeRequests,
  reviewEmployeeRequest,
  submitEmployeeAdditionRequest,
  submitEmployeeDeletionRequest,
} from "@/services/employeeRequestService";
import { listEmployees } from "@/services/employeeService";
import { useAuthStore } from "@/stores/authStore";
import type { EmployeeRequest } from "@/types/database";
import type { z } from "zod";

type AddReqForm = z.infer<typeof employeeAdditionRequestSchema>;
type DelReqForm = z.infer<typeof employeeDeletionRequestSchema>;

export function EmployeeRequestsPage() {
  const queryClient = useQueryClient();
  const { profile } = useAuthStore();
  const isOwner = profile?.role === "owner";

  const [addOpen, setAddOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<EmployeeRequest | null>(null);
  const [rejectionRemarks, setRejectionRemarks] = useState("");

  const { data: requests = [], isLoading } = useQuery({
    queryKey: ["employee-requests"],
    queryFn: listEmployeeRequests,
  });

  const { data: employees = [] } = useQuery({
    queryKey: ["employees", false],
    queryFn: () => listEmployees(false),
    enabled: !isOwner,
  });

  const addForm = useForm<AddReqForm>({
    resolver: zodResolver(employeeAdditionRequestSchema),
    defaultValues: {
      employee_name: "",
      phone: "",
      designation: "",
      employment_type: "full_time",
      salary_type: "monthly",
      proposed_salary: 0,
      joining_date: new Date().toISOString().slice(0, 10),
      additional_info: "",
      reason: "",
    },
  });

  const delForm = useForm<DelReqForm>({
    resolver: zodResolver(employeeDeletionRequestSchema),
    defaultValues: { target_employee_id: "", reason: "" },
  });

  const submitAddMutation = useMutation({
    mutationFn: (vals: AddReqForm) =>
      submitEmployeeAdditionRequest(vals, profile!.id, profile!.full_name),
    onSuccess: () => {
      toast.success("Employee addition request sent to Owner for approval.");
      queryClient.invalidateQueries({ queryKey: ["employee-requests"] });
      addForm.reset();
      setAddOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Request failed"),
  });

  const submitDelMutation = useMutation({
    mutationFn: (vals: DelReqForm) => {
      const emp = employees.find((e) => e.id === vals.target_employee_id);
      return submitEmployeeDeletionRequest(
        {
          target_employee_id: vals.target_employee_id,
          employee_name: emp?.full_name || "Employee",
          reason: vals.reason,
        },
        profile!.id,
        profile!.full_name
      );
    },
    onSuccess: () => {
      toast.success("Employee deletion request sent to Owner for approval.");
      queryClient.invalidateQueries({ queryKey: ["employee-requests"] });
      delForm.reset();
      setDelOpen(false);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Request failed"),
  });

  const reviewMutation = useMutation({
    mutationFn: ({
      id,
      decision,
      remarks,
    }: {
      id: string;
      decision: "approved" | "rejected";
      remarks?: string;
    }) => reviewEmployeeRequest(id, decision, remarks),
    onSuccess: (_, vars) => {
      toast.success(`Request ${vars.decision}.`);
      queryClient.invalidateQueries({ queryKey: ["employee-requests"] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
      setRejectTarget(null);
      setRejectionRemarks("");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Review failed"),
  });

  const pending = requests.filter((r) => r.status === "pending");
  const history = requests.filter((r) => r.status !== "pending");

  const renderTable = (rows: EmployeeRequest[]) =>
    rows.length === 0 ? (
      <EmptyState
        icon={UserCheck}
        title="No requests here"
        description={
          isOwner
            ? "Manager employee requests will appear here for approval."
            : "Submit an employee addition or deletion request for Owner review."
        }
      />
    ) : (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Type</TableHead>
            <TableHead>Employee Details</TableHead>
            <TableHead>Requested By</TableHead>
            <TableHead>Reason</TableHead>
            <TableHead>Status</TableHead>
            {isOwner && <TableHead className="text-right">Action</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell>
                <Badge variant={r.request_type === "addition" ? "info" : "warning"}>
                  {r.request_type}
                </Badge>
              </TableCell>
              <TableCell>
                <p className="font-medium">{r.employee_name}</p>
                <p className="text-xs text-muted-foreground">
                  {r.request_type === "addition"
                    ? `${r.designation || ""} • ${r.phone || ""} • ${formatCurrency(
                        r.proposed_salary
                      )} (${r.salary_type || ""})`
                    : `ID: ${r.target_employee?.employee_code || "—"}`}
                </p>
              </TableCell>
              <TableCell className="text-xs">
                <p>{r.requester?.full_name || "Manager"}</p>
                <p className="text-muted-foreground">{formatDateTime(r.created_at)}</p>
              </TableCell>
              <TableCell className="max-w-xs text-xs">
                <p>{r.reason}</p>
                {r.rejection_remarks && (
                  <p className="mt-1 text-destructive">Rejection note: {r.rejection_remarks}</p>
                )}
              </TableCell>
              <TableCell>
                <Badge
                  variant={
                    r.status === "approved"
                      ? "success"
                      : r.status === "rejected"
                      ? "destructive"
                      : "warning"
                  }
                >
                  {r.status}
                </Badge>
              </TableCell>
              {isOwner && (
                <TableCell className="text-right">
                  {r.status === "pending" ? (
                    <div className="flex justify-end gap-1.5">
                      <Button
                        size="sm"
                        onClick={() =>
                          reviewMutation.mutate({ id: r.id, decision: "approved" })
                        }
                        disabled={reviewMutation.isPending}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => setRejectTarget(r)}
                        disabled={reviewMutation.isPending}
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </Button>
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {r.reviewed_at ? formatDateTime(r.reviewed_at) : "—"}
                    </span>
                  )}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Employee Requests</h1>
          <p className="text-xs text-muted-foreground">
            {isOwner
              ? "Review and approve/reject manager requests to add or archive employees."
              : "Submit employee addition or deletion requests for Owner approval."}
          </p>
        </div>

        {!isOwner && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" />
              Request Employee Addition
            </Button>
            <Button variant="outline" onClick={() => setDelOpen(true)}>
              <Trash2 className="h-4 w-4" />
              Request Employee Deletion
            </Button>
          </div>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Approval Queue</CardTitle>
          <CardDescription>Only approved requests create or archive employee records.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="py-8 text-center text-xs text-muted-foreground">Loading requests...</p>
          ) : (
            <Tabs defaultValue="pending">
              <TabsList>
                <TabsTrigger value="pending">Pending ({pending.length})</TabsTrigger>
                <TabsTrigger value="history">Processed History ({history.length})</TabsTrigger>
              </TabsList>
              <TabsContent value="pending">{renderTable(pending)}</TabsContent>
              <TabsContent value="history">{renderTable(history)}</TabsContent>
            </Tabs>
          )}
        </CardContent>
      </Card>

      {/* Manager: Addition Request Modal */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Employee Addition Request</DialogTitle>
            <DialogDescription>Requires Owner approval before employee profile is created.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={addForm.handleSubmit((v) => submitAddMutation.mutate(v))}
            className="space-y-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Employee Name</Label>
                <Input {...addForm.register("employee_name")} />
              </div>
              <div className="space-y-1.5">
                <Label>Phone Number</Label>
                <Input {...addForm.register("phone")} />
              </div>
              <div className="space-y-1.5">
                <Label>Designation</Label>
                <Input {...addForm.register("designation")} />
              </div>
              <div className="space-y-1.5">
                <Label>Joining Date</Label>
                <Input type="date" {...addForm.register("joining_date")} />
              </div>
              <div className="space-y-1.5">
                <Label>Employment Type</Label>
                <Select
                  value={addForm.watch("employment_type")}
                  onValueChange={(v) => addForm.setValue("employment_type", v as any)}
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
                <Label>Salary Type</Label>
                <Select
                  value={addForm.watch("salary_type")}
                  onValueChange={(v) => addForm.setValue("salary_type", v as any)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="daily">Daily Wage</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Proposed Salary (INR)</Label>
                <Input type="number" step="0.01" {...addForm.register("proposed_salary")} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Additional Information</Label>
              <Input {...addForm.register("additional_info")} />
            </div>
            <div className="space-y-1.5">
              <Label>Request Reason</Label>
              <Textarea {...addForm.register("reason")} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitAddMutation.isPending}>
                Submit Request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Manager: Deletion Request Modal */}
      <Dialog open={delOpen} onOpenChange={setDelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Employee Deletion / Archival Request</DialogTitle>
            <DialogDescription>Only Owner approval archives an employee record.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={delForm.handleSubmit((v) => submitDelMutation.mutate(v))}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label>Select Employee</Label>
              <Select
                value={delForm.watch("target_employee_id")}
                onValueChange={(v) => delForm.setValue("target_employee_id", v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choose employee" />
                </SelectTrigger>
                <SelectContent>
                  {employees.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.employee_code} • {e.full_name} ({e.designation})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Reason for Deletion</Label>
              <Textarea {...delForm.register("reason")} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDelOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={submitDelMutation.isPending}>
                Submit Deletion Request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Owner: Reject with Remarks Modal */}
      <Dialog open={Boolean(rejectTarget)} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reject Request: {rejectTarget?.employee_name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Label>Rejection Remarks</Label>
            <Textarea
              value={rejectionRemarks}
              onChange={(e) => setRejectionRemarks(e.target.value)}
              placeholder="Explain why this request was rejected..."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                rejectTarget &&
                reviewMutation.mutate({
                  id: rejectTarget.id,
                  decision: "rejected",
                  remarks: rejectionRemarks,
                })
              }
              disabled={reviewMutation.isPending}
            >
              Confirm Rejection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
