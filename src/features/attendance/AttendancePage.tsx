import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck2, CheckCheck, Download, FileSpreadsheet, Search } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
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
  SHIFT_OPTIONS,
  summarizeEmployeeMonthAttendance,
} from "@/lib/attendanceUtils";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import { listAttendanceByDate, listAttendanceByMonth, upsertEmployeeAttendance } from "@/services/attendanceService";
import { listEmployees } from "@/services/employeeService";
import { exportToExcel, exportToPdf } from "@/services/exportService";
import { listProjects } from "@/services/projectService";
import { useAuthStore } from "@/stores/authStore";
import type { ShiftMultiplier } from "@/types/database";

export function AttendancePage() {
  const queryClient = useQueryClient();
  const { profile, hasPermission } = useAuthStore();
  const canMark = profile?.role === "owner" || hasPermission("can_mark_attendance");

  const [selectedDate, setSelectedDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const selectedMonth = selectedDate.slice(0, 7);
  const [search, setSearch] = useState("");
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [projectDraft, setProjectDraft] = useState<Record<string, string>>({});
  const [bulkPending, setBulkPending] = useState(false);

  const { data: employees = [], isLoading: loadingEmployees } = useQuery({
    queryKey: ["employees", false],
    queryFn: () => listEmployees(false),
  });

  const { data: dayRecords = [], isLoading: loadingDay } = useQuery({
    queryKey: ["attendance-day", selectedDate],
    queryFn: () => listAttendanceByDate(selectedDate),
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
    const map = new Map(dayRecords.map((r) => [r.employee_id, r]));
    return map;
  }, [dayRecords]);

  const markMutation = useMutation({
    mutationFn: (payload: {
      employee_id: string;
      shift_multiplier: ShiftMultiplier;
      project_id?: string | null;
      notes?: string | null;
    }) =>
      upsertEmployeeAttendance({
        employee_id: payload.employee_id,
        attendance_date: selectedDate,
        shift_multiplier: payload.shift_multiplier,
        project_id: payload.project_id,
        notes: payload.notes,
      }),
    onSuccess: (saved) => {
      toast.success(
        `Shift (${saved.shift_multiplier}) saved • Earned ${formatCurrency(saved.earned_amount)}`
      );
      queryClient.invalidateQueries({ queryKey: ["attendance-day", selectedDate] });
      queryClient.invalidateQueries({ queryKey: ["attendance-month", selectedMonth] });
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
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
            project_id: projectDraft[emp.id] || null,
            notes: notesDraft[emp.id] || null,
          })
        )
      );
      toast.success(`Marked 1 Shift for ${unmarked.length} employee(s) and updated salary accounts.`);
      queryClient.invalidateQueries({ queryKey: ["attendance-day", selectedDate] });
      queryClient.invalidateQueries({ queryKey: ["attendance-month", selectedMonth] });
      queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bulk attendance failed");
    } finally {
      setBulkPending(false);
    }
  };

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Shift-Based Employee Attendance</h1>
          <p className="text-xs text-muted-foreground">
            Mark shifts (1, 1.5, 2, 2.5, 3 or Absent). Salary accounts update automatically as Daily Rate × Shift.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="w-44"
          />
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

      {/* Day Summary Strip */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="rounded-2xl">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Date Selected</p>
            <p className="mt-1 text-lg font-bold">{formatDate(selectedDate)}</p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Marked / Total Shifts</p>
            <p className="mt-1 text-lg font-bold">
              {dayRecords.length} / {activeEmployees.length} staff • {totalDayShifts} shifts
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-cobalt-600 bg-cobalt-600 text-white">
          <CardContent className="p-4">
            <p className="text-xs text-blue-100">Total Shift Salary Accrued ({formatDate(selectedDate)})</p>
            <p className="mt-1 text-lg font-bold">{formatCurrency(totalDayPayout)}</p>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="daily">
        <TabsList>
          <TabsTrigger value="daily">Daily Roll-Call ({formatDate(selectedDate)})</TabsTrigger>
          <TabsTrigger value="monthly">Monthly Summary ({selectedMonth})</TabsTrigger>
        </TabsList>

        <TabsContent value="daily">
          <Card className="rounded-2xl">
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>All Employees Shift Sheet</CardTitle>
                <CardDescription>
                  Select shift 1, 1.5, 2, 2.5, or 3 to update the employee&apos;s earned salary immediately.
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
                      <TableHead>Select Shift (Multiplier)</TableHead>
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
                              currentShift as ShiftMultiplier
                            ).earnedAmount
                          : 0;
                      const projectId =
                        projectDraft[emp.id] ?? existing?.project_id ?? "";
                      const noteVal =
                        notesDraft[emp.id] ?? existing?.notes ?? "";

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
                            <div className="flex flex-wrap gap-1.5">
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
                                        shift_multiplier: opt.value,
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
                                className="h-8 w-36 text-xs"
                              />
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            {existing ? (
                              <div>
                                <p className="text-sm font-bold text-cobalt-600 dark:text-cobalt-400">
                                  {formatCurrency(existing.earned_amount || preview)}
                                </p>
                                <Badge variant={existing.shift_multiplier === 0 ? "destructive" : "success"}>
                                  {existing.shift_multiplier === 0
                                    ? "Absent"
                                    : `${existing.shift_multiplier}x Shift`}
                                </Badge>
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
    </div>
  );
}
