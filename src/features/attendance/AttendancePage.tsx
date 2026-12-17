import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import {
  CalendarCheck2,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FileSpreadsheet,
  MapPin,
  Search,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  calculateShiftSalary,
  deriveDailyRate,
  filterAttendanceByBranch,
  getWeekBounds,
  SHIFT_OPTIONS,
  summarizeBranchPeriodAttendance,
  summarizeEmployeeMonthAttendance,
  summarizeEmployeePeriodAttendance,
} from "@/lib/attendanceUtils";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import {
  listAttendanceByDate,
  listAttendanceByMonth,
  listAttendanceByRange,
  upsertEmployeeAttendance,
} from "@/services/attendanceService";
import { listEmployees } from "@/services/employeeService";
import { exportToExcel, exportToPdf } from "@/services/exportService";
import { listProjects } from "@/services/projectService";
import { useAuthStore } from "@/stores/authStore";
import type { AttendanceBranch, Employee } from "@/types/database";

export function AttendancePage() {
  const queryClient = useQueryClient();
  const { profile, hasPermission } = useAuthStore();
  const canMark = profile?.role === "owner" || hasPermission("can_mark_attendance");

  const todayStr = format(new Date(), "yyyy-MM-dd");
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [weekAnchor, setWeekAnchor] = useState(todayStr);
  const selectedMonth = selectedDate.slice(0, 7);
  const [search, setSearch] = useState("");
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [projectDraft, setProjectDraft] = useState<Record<string, string>>({});
  const [branchDraft, setBranchDraft] = useState<Record<string, AttendanceBranch>>({});
  const [weeklyBranchFilter, setWeeklyBranchFilter] = useState<"all" | AttendanceBranch>("all");
  const [bulkPending, setBulkPending] = useState(false);

  // Modal for adjusting any past/present date's shift (preset or custom multiplier)
  const [editModal, setEditModal] = useState<{
    employee: Employee;
    dateStr: string;
    shift: string;
    branch: AttendanceBranch;
    notes: string;
    projectId: string;
  } | null>(null);

  const week = useMemo(() => getWeekBounds(weekAnchor), [weekAnchor]);

  const { data: employees = [], isLoading: loadingEmployees } = useQuery({
    queryKey: ["employees", false],
    queryFn: () => listEmployees(false),
  });

  const { data: dayRecords = [], isLoading: loadingDay } = useQuery({
    queryKey: ["attendance-day", selectedDate],
    queryFn: () => listAttendanceByDate(selectedDate),
  });

  const { data: weekRecords = [], isLoading: loadingWeek } = useQuery({
    queryKey: ["attendance-week", week.weekStart, week.weekEnd],
    queryFn: () => listAttendanceByRange(week.weekStart, week.weekEnd),
  });

  const { data: monthRecords = [] } = useQuery({
    queryKey: ["attendance-month", selectedMonth],
    queryFn: () => listAttendanceByMonth(selectedMonth),
  });

  const { data: projects = [] } = useQuery({
    queryKey: ["projects"],
    queryFn: listProjects,
  });

  const activeEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (e.status !== "active") return false;
      if (!q) return true;
      return (
        e.full_name.toLowerCase().includes(q) ||
        e.employee_code.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q)
      );
    });
  }, [employees, search]);

  const recordByEmp = useMemo(() => {
    return new Map(dayRecords.map((r) => [r.employee_id, r]));
  }, [dayRecords]);

  const markMutation = useMutation({
    mutationFn: (payload: {
      employee_id: string;
      attendance_date?: string;
      shift_multiplier: number;
      branch?: AttendanceBranch;
      project_id?: string | null;
      notes?: string | null;
    }) =>
      upsertEmployeeAttendance({
        employee_id: payload.employee_id,
        attendance_date: payload.attendance_date || selectedDate,
        shift_multiplier: payload.shift_multiplier,
        branch: payload.branch || "main",
        project_id: payload.project_id,
        notes: payload.notes,
      }),
    onSuccess: (saved) => {
      const branchLabel = (saved.branch || "main") === "pollachi" ? "Pollachi" : "Main";
      toast.success(
        `Shift (${saved.shift_multiplier}x • ${branchLabel}) saved for ${formatDate(saved.attendance_date)} • Earned ${formatCurrency(saved.earned_amount)}`
      );
      queryClient.invalidateQueries({ queryKey: ["attendance-day"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-week"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-month"] });
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
      setEditModal(null);
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : "Failed to save shift attendance"),
  });

  const handleBulkMarkOneShift = async () => {
    const unmarked = activeEmployees.filter((emp) => !recordByEmp.has(emp.id));
    if (unmarked.length === 0) {
      toast.info("All active employees already have attendance marked for this date.");
      return;
    }
    setBulkPending(true);
    try {
      await Promise.all(
        unmarked.map((emp) =>
          upsertEmployeeAttendance({
            employee_id: emp.id,
            attendance_date: selectedDate,
            shift_multiplier: 1,
            branch: branchDraft[emp.id] || "main",
            project_id: projectDraft[emp.id] || null,
            notes: notesDraft[emp.id] || null,
          })
        )
      );
      toast.success(`Marked 1 Shift for ${unmarked.length} employee(s) and updated salary accounts.`);
      queryClient.invalidateQueries({ queryKey: ["attendance-day"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-week"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-month"] });
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bulk attendance failed");
    } finally {
      setBulkPending(false);
    }
  };

  const filteredWeekRecords = useMemo(
    () => filterAttendanceByBranch(weekRecords, weeklyBranchFilter),
    [weekRecords, weeklyBranchFilter]
  );

  const filteredWeekMap = useMemo(() => {
    const map = new Map<string, typeof weekRecords[number]>();
    for (const r of filteredWeekRecords) {
      map.set(`${r.employee_id}:${r.attendance_date}`, r);
    }
    return map;
  }, [filteredWeekRecords]);

  const weeklySummaryRows = useMemo(() => {
    const rows = activeEmployees.map((emp) => {
      const summary = summarizeEmployeePeriodAttendance(
        filteredWeekRecords,
        emp.id,
        week.weekStart,
        week.weekEnd
      );
      const pollachiSummary = summarizeEmployeePeriodAttendance(
        filterAttendanceByBranch(weekRecords, "pollachi"),
        emp.id,
        week.weekStart,
        week.weekEnd
      );
      return {
        employee: emp,
        dailyRate: deriveDailyRate(emp.salary_type, Number(emp.salary_amount)),
        ...summary,
        pollachiShifts: pollachiSummary.totalShifts,
        pollachiEarned: pollachiSummary.totalEarned,
      };
    });
    if (weeklyBranchFilter === "all") return rows;
    return rows.filter((r) => r.daysMarked > 0);
  }, [activeEmployees, filteredWeekRecords, weekRecords, week.weekStart, week.weekEnd, weeklyBranchFilter]);

  const monthlySummaryRows = useMemo(() => {
    return activeEmployees.map((emp) => {
      const summary = summarizeEmployeeMonthAttendance(monthRecords, emp.id, selectedMonth);
      return {
        employee: emp,
        dailyRate: deriveDailyRate(emp.salary_type, Number(emp.salary_amount)),
        ...summary,
      };
    });
  }, [activeEmployees, monthRecords, selectedMonth]);

  const totalDayPayout = dayRecords.reduce((s, r) => s + Number(r.earned_amount || 0), 0);
  const totalDayShifts = dayRecords.reduce((s, r) => s + Number(r.shift_multiplier || 0), 0);
  const totalWeekPayout = filteredWeekRecords.reduce((s, r) => s + Number(r.earned_amount || 0), 0);
  const totalWeekShifts = filteredWeekRecords.reduce((s, r) => s + Number(r.shift_multiplier || 0), 0);
  const mainWeekStats = useMemo(
    () => summarizeBranchPeriodAttendance(weekRecords, week.weekStart, week.weekEnd, "main"),
    [weekRecords, week.weekStart, week.weekEnd]
  );
  const pollachiWeekStats = useMemo(
    () => summarizeBranchPeriodAttendance(weekRecords, week.weekStart, week.weekEnd, "pollachi"),
    [weekRecords, week.weekStart, week.weekEnd]
  );

  const shiftDateBy = (delta: number) => {
    const next = format(addDays(parseISO(selectedDate), delta), "yyyy-MM-dd");
    setSelectedDate(next);
    setWeekAnchor(next);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Shift-Based Employee Attendance</h1>
          <p className="text-xs text-muted-foreground">
            Mark or adjust shifts for today or any previous date (1, 1.5, 2, 2.5, 3, or custom). Salary accounts update automatically.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-border bg-card p-1">
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              onClick={() => shiftDateBy(-1)}
              title="Previous Day"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) {
                  setSelectedDate(e.target.value);
                  setWeekAnchor(e.target.value);
                }
              }}
              className="h-8 w-40 border-0 shadow-none"
            />
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              onClick={() => shiftDateBy(1)}
              title="Next Day"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            {selectedDate !== todayStr && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                onClick={() => {
                  setSelectedDate(todayStr);
                  setWeekAnchor(todayStr);
                }}
              >
                Today
              </Button>
            )}
          </div>

          {canMark && (
            <Button
              size="sm"
              onClick={handleBulkMarkOneShift}
              disabled={bulkPending || activeEmployees.length === 0}
              className="bg-cobalt-600 text-white hover:bg-cobalt-500"
            >
              <CheckCheck className="h-4 w-4" />
              {bulkPending ? "Marking..." : "Mark Unmarked as 1 Shift"}
            </Button>
          )}
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="rounded-2xl">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">
              Selected Date {selectedDate < todayStr ? "(Past Date Edit Mode)" : "(Today)"}
            </p>
            <p className="mt-1 text-lg font-bold">{formatDate(selectedDate)}</p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Day Marked / Shifts</p>
            <p className="mt-1 text-lg font-bold">
              {dayRecords.length} / {activeEmployees.length} staff • {totalDayShifts} shifts
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-cobalt-600 bg-cobalt-600 text-white">
          <CardContent className="p-4">
            <p className="text-xs text-blue-100">Day Shift Salary Accrued</p>
            <p className="mt-1 text-lg font-bold">{formatCurrency(totalDayPayout)}</p>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="daily">
        <TabsList>
          <TabsTrigger value="daily">Daily Roll-Call ({formatDate(selectedDate)})</TabsTrigger>
          <TabsTrigger value="weekly">Weekly Summary ({week.label})</TabsTrigger>
          <TabsTrigger value="monthly">Monthly Summary ({selectedMonth})</TabsTrigger>
        </TabsList>

        {/* TAB 1: DAILY ROLL-CALL (Works for Today OR Any Past Date!) */}
        <TabsContent value="daily">
          <Card className="rounded-2xl">
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>
                  Shift Sheet • {formatDate(selectedDate)}
                </CardTitle>
                <CardDescription>
                  Click any shift (1, 1.5, 2, 2.5, 3, Absent) or Custom to set or adjust shifts anytime.
                </CardDescription>
              </div>
              <div className="relative sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search employee..."
                  className="pl-8"
                />
              </div>
            </CardHeader>
            <CardContent>
              {loadingEmployees || loadingDay ? (
                <p className="py-8 text-center text-xs text-muted-foreground">Loading attendance sheet...</p>
              ) : activeEmployees.length === 0 ? (
                <EmptyState
                  icon={CalendarCheck2}
                  title="No active employees found"
                  description="Add active employees first to mark shift-based attendance."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Daily Rate</TableHead>
                      <TableHead>Branch</TableHead>
                      <TableHead>Select / Change Shift</TableHead>
                      <TableHead>Project / Notes</TableHead>
                      <TableHead className="text-right">Day Salary</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeEmployees.map((emp) => {
                      const existing = recordByEmp.get(emp.id);
                      const dailyRate = deriveDailyRate(emp.salary_type, Number(emp.salary_amount));
                      const currentShift = existing ? Number(existing.shift_multiplier) : null;
                      const preview =
                        currentShift !== null
                          ? calculateShiftSalary(
                              emp.salary_type,
                              Number(emp.salary_amount),
                              currentShift
                            ).earnedAmount
                          : 0;
                      const projectId = projectDraft[emp.id] ?? existing?.project_id ?? "";
                      const noteVal = notesDraft[emp.id] ?? existing?.notes ?? "";
                      const empBranch: AttendanceBranch =
                        branchDraft[emp.id] ?? existing?.branch ?? "main";

                      return (
                        <TableRow key={emp.id}>
                          <TableCell>
                            <p className="font-semibold text-foreground">{emp.full_name}</p>
                            <p className="text-xs text-muted-foreground">
                              {emp.employee_code} • {emp.designation}
                            </p>
                          </TableCell>
                          <TableCell className="text-xs">
                            <p className="font-medium">{formatCurrency(dailyRate)} / shift</p>
                            <p className="text-[11px] text-muted-foreground capitalize">
                              {emp.salary_type} ({formatCurrency(emp.salary_amount)})
                            </p>
                          </TableCell>
                          <TableCell>
                            <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
                              {(["main", "pollachi"] as const).map((b) => {
                                const isActiveBranch = empBranch === b;
                                return (
                                  <button
                                    key={b}
                                    type="button"
                                    disabled={!canMark || markMutation.isPending}
                                    onClick={() => {
                                      setBranchDraft((prev) => ({ ...prev, [emp.id]: b }));
                                      if (existing && (existing.branch || "main") !== b) {
                                        markMutation.mutate({
                                          employee_id: emp.id,
                                          attendance_date: selectedDate,
                                          shift_multiplier: Number(existing.shift_multiplier),
                                          branch: b,
                                          project_id: projectId || null,
                                          notes: noteVal || null,
                                        });
                                      }
                                    }}
                                    className={cn(
                                      "rounded-md px-2.5 py-1 text-[11px] font-semibold transition",
                                      isActiveBranch
                                        ? b === "pollachi"
                                          ? "bg-amber-500 text-white shadow-xs"
                                          : "bg-primary text-primary-foreground shadow-xs"
                                        : "text-muted-foreground hover:text-foreground",
                                      !canMark && "cursor-not-allowed opacity-60"
                                    )}
                                  >
                                    {b === "pollachi" ? "Pollachi" : "Main"}
                                  </button>
                                );
                              })}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {SHIFT_OPTIONS.map((opt) => {
                                const active = currentShift === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    disabled={!canMark || markMutation.isPending}
                                    onClick={() =>
                                      markMutation.mutate({
                                        employee_id: emp.id,
                                        attendance_date: selectedDate,
                                        shift_multiplier: opt.value,
                                        branch: empBranch,
                                        project_id: projectId || null,
                                        notes: noteVal || null,
                                      })
                                    }
                                    className={cn(
                                      "rounded-full border px-2.5 py-1 text-xs font-semibold transition",
                                      active
                                        ? opt.value === 0
                                          ? "border-destructive bg-destructive text-destructive-foreground"
                                          : "border-cobalt-600 bg-cobalt-600 text-white shadow-xs"
                                        : "border-border bg-background text-foreground hover:border-cobalt-600/50 hover:bg-muted",
                                      !canMark && "cursor-not-allowed opacity-60"
                                    )}
                                  >
                                    {opt.shortLabel}
                                  </button>
                                );
                              })}
                              {canMark && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditModal({
                                      employee: emp,
                                      dateStr: selectedDate,
                                      shift: String(currentShift ?? 1),
                                      branch: empBranch,
                                      notes: noteVal,
                                      projectId,
                                    })
                                  }
                                  title="Custom shift or adjust date"
                                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:border-cobalt-600 hover:text-foreground"
                                >
                                  <Edit3 className="h-3 w-3" />
                                  Custom
                                </button>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-1.5 sm:flex-row">
                              <select
                                disabled={!canMark}
                                value={projectId}
                                onChange={(e) =>
                                  setProjectDraft((prev) => ({
                                    ...prev,
                                    [emp.id]: e.target.value,
                                  }))
                                }
                                className="h-8 rounded-lg border border-input bg-background px-2 text-xs"
                              >
                                <option value="">General / Workshop</option>
                                {projects.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.order_code} • {p.project_name}
                                  </option>
                                ))}
                              </select>
                              <Input
                                disabled={!canMark}
                                value={noteVal}
                                onChange={(e) =>
                                  setNotesDraft((prev) => ({
                                    ...prev,
                                    [emp.id]: e.target.value,
                                  }))
                                }
                                placeholder="Remarks..."
                                className="h-8 w-32 text-xs"
                              />
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            {existing ? (
                              <div className="space-y-1">
                                <p className="text-sm font-bold text-cobalt-600 dark:text-cobalt-400">
                                  {formatCurrency(existing.earned_amount || preview)}
                                </p>
                                <div className="flex justify-end gap-1">
                                  {(existing.branch || "main") === "pollachi" && (
                                    <Badge variant="warning">Pollachi</Badge>
                                  )}
                                  <Badge variant={existing.shift_multiplier === 0 ? "destructive" : "success"}>
                                    {existing.shift_multiplier === 0
                                      ? "Absent"
                                      : `${existing.shift_multiplier}x Shift`}
                                  </Badge>
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">Not marked</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: WEEKLY SUMMARY (Mon - Sun) with inline click-to-edit previous shifts */}
        <TabsContent value="weekly">
          <div className="mb-4 grid gap-4 sm:grid-cols-3">
            <Card className="rounded-2xl">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">All Branches (Week Total)</p>
                <p className="mt-1 text-lg font-bold">
                  {formatCurrency(mainWeekStats.totalEarned + pollachiWeekStats.totalEarned)}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {mainWeekStats.totalShifts + pollachiWeekStats.totalShifts} total shifts
                </p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Main Branch (Weekly)</p>
                <p className="mt-1 text-lg font-bold">{formatCurrency(mainWeekStats.totalEarned)}</p>
                <p className="text-[11px] text-muted-foreground">
                  {mainWeekStats.staffCount} staff • {mainWeekStats.totalShifts} shifts
                </p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl border-amber-500/40 bg-amber-500/10">
              <CardContent className="p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                  <MapPin className="h-3.5 w-3.5" />
                  Pollachi Branch (Weekly)
                </p>
                <p className="mt-1 text-lg font-bold text-amber-600 dark:text-amber-400">
                  {formatCurrency(pollachiWeekStats.totalEarned)}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {pollachiWeekStats.staffCount} staff • {pollachiWeekStats.totalShifts} shifts
                </p>
              </CardContent>
            </Card>
          </div>

          <Card className="rounded-2xl">
            <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <CardTitle>
                  Weekly Attendance {weeklyBranchFilter === "pollachi" ? "• Pollachi Branch" : weeklyBranchFilter === "main" ? "• Main Branch" : "& Shift Summary"}
                </CardTitle>
                <CardDescription>
                  {week.label} • {totalWeekShifts} shifts ({weeklyBranchFilter === "all" ? "All Branches" : weeklyBranchFilter === "pollachi" ? "Pollachi" : "Main"}) • Wage Total:{" "}
                  <strong className="text-foreground">{formatCurrency(totalWeekPayout)}</strong>. Click any day cell to adjust shift or branch.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-lg border border-border bg-muted/40 p-1">
                  {(
                    [
                      { id: "all", label: "All Branches" },
                      { id: "main", label: "Main" },
                      { id: "pollachi", label: "Pollachi" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setWeeklyBranchFilter(item.id)}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        weeklyBranchFilter === item.id
                          ? item.id === "pollachi"
                            ? "bg-amber-500 text-white shadow-sm"
                          : "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1 rounded-xl border border-border bg-background p-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    onClick={() =>
                      setWeekAnchor((w) => format(addDays(parseISO(w), -7), "yyyy-MM-dd"))
                    }
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="px-2 text-xs font-semibold">{week.label}</span>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    onClick={() =>
                      setWeekAnchor((w) => format(addDays(parseISO(w), 7), "yyyy-MM-dd"))
                    }
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToExcel(
                      `Weekly_Attendance_${week.weekStart}`,
                      `Weekly_Attendance_${week.weekStart}_to_${week.weekEnd}`,
                      [
                        { header: "Emp ID", accessor: (r) => r.employee.employee_code },
                        { header: "Name", accessor: (r) => r.employee.full_name },
                        ...week.days.map((d) => ({
                          header: `${d.shortDay} ${d.shortDate}`,
                          accessor: (r: typeof weeklySummaryRows[number]) => {
                            const rec = filteredWeekMap.get(`${r.employee.id}:${d.dateStr}`);
                            if (!rec) return "-";
                            return `${Number(rec.shift_multiplier)}${(rec.branch || "main") === "pollachi" ? " (Pollachi)" : ""}`;
                          },
                        })),
                        { header: "Pollachi Shifts", accessor: (r) => r.pollachiShifts },
                        { header: "Pollachi Wage (INR)", accessor: (r) => r.pollachiEarned },
                        { header: "Week Shifts", accessor: (r) => r.totalShifts },
                        { header: "Week Salary (INR)", accessor: (r) => r.totalEarned },
                      ],
                      weeklySummaryRows
                    )
                  }
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  Excel
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToPdf(
                      `Weekly Shift Attendance (${week.label})`,
                      "ASM INTERIORS Weekend Payroll Attendance Breakdown",
                      `Weekly_Attendance_${week.weekStart}`,
                      [
                        { header: "Emp ID", accessor: (r) => r.employee.employee_code },
                        { header: "Employee", accessor: (r) => r.employee.full_name },
                        { header: "Days Present", accessor: (r) => r.presentDays },
                        { header: "Week Shifts", accessor: (r) => r.totalShifts },
                        { header: "Rate/Shift", accessor: (r) => formatCurrency(r.dailyRate) },
                        { header: "Week Earned", accessor: (r) => formatCurrency(r.totalEarned) },
                      ],
                      weeklySummaryRows
                    )
                  }
                >
                  <Download className="h-4 w-4" />
                  PDF
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {loadingWeek ? (
                <p className="py-8 text-center text-xs text-muted-foreground">Loading weekly summary...</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      {week.days.map((d) => (
                        <TableHead key={d.dateStr} className="text-center">
                          <div>{d.shortDay}</div>
                          <div className="text-[10px] font-normal">{d.shortDate}</div>
                        </TableHead>
                      ))}
                      <TableHead className="text-right">Pollachi</TableHead>
                      <TableHead className="text-right">Shifts</TableHead>
                      <TableHead className="text-right">Week Salary</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {weeklySummaryRows.map((row) => (
                      <TableRow key={row.employee.id}>
                        <TableCell>
                          <p className="font-medium">{row.employee.full_name}</p>
                          <p className="text-[11px] text-muted-foreground">{row.employee.employee_code}</p>
                        </TableCell>
                        {week.days.map((d) => {
                          const rec = filteredWeekMap.get(`${row.employee.id}:${d.dateStr}`);
                          const shiftVal = rec ? Number(rec.shift_multiplier) : null;
                          const isPollachi = (rec?.branch || "main") === "pollachi";
                          return (
                            <TableCell key={d.dateStr} className="text-center">
                              <button
                                type="button"
                                disabled={!canMark}
                                onClick={() =>
                                  setEditModal({
                                    employee: row.employee,
                                    dateStr: d.dateStr,
                                    shift: String(shiftVal ?? 1),
                                    branch: rec?.branch || "main",
                                    notes: rec?.notes || "",
                                    projectId: rec?.project_id || "",
                                  })
                                }
                                title={canMark ? `Edit ${row.employee.full_name} shift on ${d.shortDate}` : ""}
                                className={cn(
                                  "inline-flex min-w-9 items-center justify-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold transition",
                                  shiftVal === null
                                    ? "border border-dashed border-border text-muted-foreground hover:border-cobalt-600"
                                    : shiftVal === 0
                                    ? "bg-destructive/15 text-destructive"
                                    : isPollachi
                                    ? "bg-amber-500/20 text-amber-600 dark:text-amber-400 hover:bg-amber-500 hover:text-white"
                                    : "bg-cobalt-600/15 text-cobalt-600 dark:text-cobalt-400 hover:bg-cobalt-600 hover:text-white",
                                  !canMark && "cursor-default"
                                )}
                              >
                                {shiftVal === null ? "—" : shiftVal === 0 ? "A" : `${shiftVal}x`}
                                {isPollachi && shiftVal !== null && shiftVal > 0 && (
                                  <span className="text-[9px] font-bold">P</span>
                                )}
                              </button>
                            </TableCell>
                          );
                        })}
                        <TableCell className="text-right text-xs">
                          {row.pollachiShifts > 0 ? (
                            <div>
                              <span className="font-semibold text-amber-600 dark:text-amber-400">
                                {row.pollachiShifts}x
                              </span>
                              <p className="text-[10px] text-muted-foreground">
                                {formatCurrency(row.pollachiEarned)}
                              </p>
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right text-xs font-bold">
                          {row.totalShifts}
                        </TableCell>
                        <TableCell className="text-right text-sm font-bold text-cobalt-600 dark:text-cobalt-400">
                          {formatCurrency(row.totalEarned)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: MONTHLY SUMMARY */}
        <TabsContent value="monthly">
          <Card className="rounded-2xl">
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Monthly Shift & Wage Summary ({selectedMonth})</CardTitle>
                <CardDescription>
                  Total shifts worked and shift-calculated earnings synced to Salary Accounts.
                </CardDescription>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToExcel(
                      `Attendance_${selectedMonth}`,
                      `Attendance_Report_${selectedMonth}`,
                      [
                        { header: "Emp ID", accessor: (r) => r.employee.employee_code },
                        { header: "Name", accessor: (r) => r.employee.full_name },
                        { header: "Designation", accessor: (r) => r.employee.designation },
                        { header: "Days Present", accessor: (r) => r.presentDays },
                        { header: "Total Shifts", accessor: (r) => r.totalShifts },
                        { header: "Daily Rate (INR)", accessor: (r) => r.dailyRate },
                        { header: "Earned Salary (INR)", accessor: (r) => r.totalEarned },
                      ],
                      monthlySummaryRows
                    )
                  }
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  Excel
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToPdf(
                      `Monthly Shift Attendance Report (${selectedMonth})`,
                      "ASM INTERIORS Workforce Shift & Salary Accrual Summary",
                      `Attendance_Report_${selectedMonth}`,
                      [
                        { header: "Emp ID", accessor: (r) => r.employee.employee_code },
                        { header: "Name", accessor: (r) => r.employee.full_name },
                        { header: "Present Days", accessor: (r) => r.presentDays },
                        { header: "Total Shifts", accessor: (r) => r.totalShifts },
                        { header: "Daily Rate", accessor: (r) => formatCurrency(r.dailyRate) },
                        { header: "Shift Earned", accessor: (r) => formatCurrency(r.totalEarned) },
                      ],
                      monthlySummaryRows
                    )
                  }
                >
                  <Download className="h-4 w-4" />
                  PDF
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Days Marked</TableHead>
                    <TableHead>Present Days</TableHead>
                    <TableHead>Total Shifts</TableHead>
                    <TableHead>Rate / Shift</TableHead>
                    <TableHead className="text-right">Total Earned ({selectedMonth})</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {monthlySummaryRows.map((row) => (
                    <TableRow key={row.employee.id}>
                      <TableCell>
                        <p className="font-medium">{row.employee.full_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {row.employee.employee_code} • {row.employee.designation}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs">{row.daysMarked}</TableCell>
                      <TableCell className="text-xs">{row.presentDays}</TableCell>
                      <TableCell className="text-xs font-semibold">{row.totalShifts}</TableCell>
                      <TableCell className="text-xs">{formatCurrency(row.dailyRate)}</TableCell>
                      <TableCell className="text-right text-sm font-bold text-cobalt-600 dark:text-cobalt-400">
                        {formatCurrency(row.totalEarned)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Adjust / Custom Shift Modal (works for any past or current date) */}
      <Dialog open={Boolean(editModal)} onOpenChange={(o) => !o && setEditModal(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Adjust Shift • {editModal?.employee.full_name}</DialogTitle>
            <DialogDescription>
              Change shift for any date — daily salary updates automatically.
            </DialogDescription>
          </DialogHeader>
          {editModal && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label>Attendance Date</Label>
                <Input
                  type="date"
                  value={editModal.dateStr}
                  onChange={(e) =>
                    setEditModal((prev) => (prev ? { ...prev, dateStr: e.target.value } : null))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label>Quick Preset Shifts</Label>
                <div className="flex flex-wrap gap-1.5">
                  {[0, 0.5, 1, 1.5, 2, 2.5, 3].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() =>
                        setEditModal((prev) => (prev ? { ...prev, shift: String(val) } : null))
                      }
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-semibold transition",
                        Number(editModal.shift) === val
                          ? "border-cobalt-600 bg-cobalt-600 text-white"
                          : "border-border hover:border-cobalt-600/50"
                      )}
                    >
                      {val === 0 ? "Absent (0)" : `${val}x`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Or Enter Custom Shift Multiplier (0 – 10)</Label>
                <Input
                  type="number"
                  step="0.25"
                  min="0"
                  max="10"
                  value={editModal.shift}
                  onChange={(e) =>
                    setEditModal((prev) => (prev ? { ...prev, shift: e.target.value } : null))
                  }
                />
                <p className="text-xs text-muted-foreground">
                  Calculated Pay:{" "}
                  <strong className="text-foreground">
                    {formatCurrency(
                      calculateShiftSalary(
                        editModal.employee.salary_type,
                        Number(editModal.employee.salary_amount),
                        Math.max(0, Number(editModal.shift) || 0)
                      ).earnedAmount
                    )}
                  </strong>
                </p>
              </div>

              <div className="space-y-1.5">
                <Label>Branch Location</Label>
                <div className="grid grid-cols-2 gap-2">
                  {(["main", "pollachi"] as const).map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() =>
                        setEditModal((prev) => (prev ? { ...prev, branch: b } : null))
                      }
                      className={cn(
                        "rounded-lg border px-3 py-2 text-xs font-semibold transition",
                        editModal.branch === b
                          ? b === "pollachi"
                            ? "border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-400"
                            : "border-primary bg-primary/15 text-primary"
                          : "border-border text-muted-foreground hover:bg-muted"
                      )}
                    >
                      {b === "pollachi" ? "Pollachi Branch" : "Main Branch"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Remarks</Label>
                <Input
                  value={editModal.notes}
                  onChange={(e) =>
                    setEditModal((prev) => (prev ? { ...prev, notes: e.target.value } : null))
                  }
                  placeholder="Optional reason for shift adjustment..."
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditModal(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!editModal) return;
                const parsed = Number(editModal.shift);
                if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10) {
                  toast.error("Shift must be between 0 and 10");
                  return;
                }
                markMutation.mutate({
                  employee_id: editModal.employee.id,
                  attendance_date: editModal.dateStr,
                  shift_multiplier: parsed,
                  branch: editModal.branch,
                  project_id: editModal.projectId || null,
                  notes: editModal.notes || null,
                });
              }}
              disabled={markMutation.isPending}
            >
              {markMutation.isPending ? "Saving..." : "Save Adjusted Shift"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
