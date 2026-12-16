import { supabase } from "@/lib/supabase";
import {
  endOfDay,
  endOfMonth,
  endOfWeek,
  endOfYear,
  format,
  startOfDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
} from "date-fns";

export type DateFilterPreset = "today" | "week" | "month" | "year" | "custom";

export interface DateRangeFilter {
  preset: DateFilterPreset;
  from: string;
  to: string;
}

export function resolveDateRange(
  preset: DateFilterPreset,
  customFrom?: string,
  customTo?: string
): { from: string; to: string } {
  const now = new Date();
  if (preset === "today") {
    return {
      from: format(startOfDay(now), "yyyy-MM-dd"),
      to: format(endOfDay(now), "yyyy-MM-dd"),
    };
  }
  if (preset === "week") {
    return {
      from: format(startOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd"),
      to: format(endOfWeek(now, { weekStartsOn: 1 }), "yyyy-MM-dd"),
    };
  }
  if (preset === "month") {
    return {
      from: format(startOfMonth(now), "yyyy-MM-dd"),
      to: format(endOfMonth(now), "yyyy-MM-dd"),
    };
  }
  if (preset === "year") {
    return {
      from: format(startOfYear(now), "yyyy-MM-dd"),
      to: format(endOfYear(now), "yyyy-MM-dd"),
    };
  }
  return {
    from: customFrom || format(startOfMonth(now), "yyyy-MM-dd"),
    to: customTo || format(endOfMonth(now), "yyyy-MM-dd"),
  };
}

export async function fetchOwnerDashboardData(from: string, to: string) {
  const todayStr = format(new Date(), "yyyy-MM-dd");

  const [
    employeesRes,
    managersRes,
    projectsRes,
    requestsRes,
    transactionsRes,
    lendersRes,
    updatesRes,
    activityRes,
  ] = await Promise.all([
    supabase.from("employees").select("id, status, deleted_at"),
    supabase.from("profiles").select("id, full_name, status, role").eq("role", "manager"),
    supabase
      .from("projects")
      .select(
        "id, order_code, project_name, current_status, order_date, expected_completion_date, actual_completion_date, budget, assigned_manager_id, customer:customers(full_name), assigned_manager:profiles!projects_assigned_manager_id_fkey(full_name)"
      )
      .order("created_at", { ascending: false }),
    supabase
      .from("employee_requests")
      .select("id, request_type, employee_name, status, created_at, requester:profiles!employee_requests_requested_by_fkey(full_name)")
      .eq("status", "pending")
      .order("created_at", { ascending: false }),
    supabase
      .from("account_transactions")
      .select("id, transaction_code, transaction_date, transaction_type, direction, amount, description, is_reversed, reversed_transaction_id, financial_account:financial_accounts!account_transactions_financial_account_id_fkey(account_name)")
      .gte("transaction_date", from)
      .lte("transaction_date", to)
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("lenders").select("id, company_name, current_outstanding_balance").eq("is_active", true),
    supabase
      .from("project_updates")
      .select("id, previous_status, new_status, remarks, created_at, project:projects(order_code, project_name), updater:profiles!project_updates_updated_by_fkey(full_name)")
      .order("created_at", { ascending: false })
      .limit(8),
    supabase
      .from("activity_logs")
      .select("id, action, entity_type, created_at, metadata, actor:profiles!activity_logs_actor_id_fkey(full_name, role)")
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  const employees = (employeesRes.data ?? []).filter((e) => !e.deleted_at);
  const managers = managersRes.data ?? [];
  const projects = projectsRes.data ?? [];
  const pendingRequests = requestsRes.data ?? [];
  const transactions = transactionsRes.data ?? [];
  const lenders = lendersRes.data ?? [];

  const activeEmployees = employees.filter((e) => e.status === "active").length;
  const completedProjects = projects.filter((p) => p.current_status === "Completed").length;
  const newOrders = projects.filter(
    (p) => p.current_status === "New Order" && p.order_date >= from && p.order_date <= to
  ).length;
  const activeProjects = projects.filter((p) => p.current_status !== "Completed").length;
  const projectsInProgress = projects.filter(
    (p) => p.current_status !== "New Order" && p.current_status !== "Completed"
  ).length;
  const delayedProjects = projects.filter(
    (p) =>
      p.current_status !== "Completed" &&
      p.expected_completion_date &&
      p.expected_completion_date < todayStr
  ).length;

  const validTx = transactions.filter((t) => !t.is_reversed && !t.reversed_transaction_id);
  const totalIncome = validTx
    .filter((t) => t.transaction_type === "income" || t.transaction_type === "customer_payment")
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);

  const totalOperatingExpenses = validTx
    .filter(
      (t) =>
        t.transaction_type === "operating_expense" ||
        t.transaction_type === "vendor_payment" ||
        t.transaction_type === "interest_payment"
    )
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);

  const outstandingLenderBalance = lenders.reduce(
    (sum, l) => sum + Number(l.current_outstanding_balance || 0),
    0
  );

  const upcomingDeadlines = projects
    .filter(
      (p) =>
        p.current_status !== "Completed" &&
        p.expected_completion_date &&
        p.expected_completion_date >= todayStr
    )
    .sort((a, b) =>
      (a.expected_completion_date || "").localeCompare(b.expected_completion_date || "")
    )
    .slice(0, 6);

  return {
    kpis: {
      totalEmployees: employees.length,
      activeEmployees,
      totalManagers: managers.length,
      activeProjects,
      newOrders,
      projectsInProgress,
      completedProjects,
      delayedProjects,
      pendingEmployeeRequests: pendingRequests.length,
      totalIncome,
      totalOperatingExpenses,
      outstandingLenderBalance,
    },
    recentOrders: projects.slice(0, 6),
    recentUpdates: updatesRes.data ?? [],
    recentTransactions: validTx.slice(0, 6),
    pendingRequests: pendingRequests.slice(0, 6),
    managerActivity: activityRes.data ?? [],
    upcomingDeadlines,
    allProjects: projects,
    allTransactions: validTx,
  };
}

export async function fetchManagerDashboardData(managerId: string) {
  const todayStr = format(new Date(), "yyyy-MM-dd");

  const [projectsRes, requestsRes, updatesRes] = await Promise.all([
    supabase
      .from("projects")
      .select(
        "id, order_code, project_name, current_status, order_date, expected_completion_date, budget, customer:customers(full_name)"
      )
      .or(`assigned_manager_id.eq.${managerId},created_by.eq.${managerId}`)
      .order("created_at", { ascending: false }),
    supabase
      .from("employee_requests")
      .select("id, request_type, employee_name, status, created_at, rejection_remarks")
      .eq("requested_by", managerId)
      .order("created_at", { ascending: false })
      .limit(8),
    supabase
      .from("project_updates")
      .select("id, previous_status, new_status, remarks, created_at, project:projects(order_code, project_name)")
      .eq("updated_by", managerId)
      .order("created_at", { ascending: false })
      .limit(8),
  ]);

  const projects = projectsRes.data ?? [];
  const activeProjects = projects.filter((p) => p.current_status !== "Completed").length;
  const completedProjects = projects.filter((p) => p.current_status === "Completed").length;
  const delayedProjects = projects.filter(
    (p) =>
      p.current_status !== "Completed" &&
      p.expected_completion_date &&
      p.expected_completion_date < todayStr
  ).length;

  return {
    kpis: {
      totalAssignedProjects: projects.length,
      activeProjects,
      completedProjects,
      delayedProjects,
    },
    recentProjects: projects.slice(0, 8),
    myRequests: requestsRes.data ?? [],
    myUpdates: updatesRes.data ?? [],
  };
}
