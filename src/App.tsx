import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { AppShell } from "@/components/layout/AppShell";
import { AttendancePage } from "@/features/attendance/AttendancePage";
import { CompanyAccountsPage } from "@/features/accounts/CompanyAccountsPage";
import { FinancialAnalyticsPage } from "@/features/accounts/FinancialAnalyticsPage";
import { LoginPage } from "@/features/authentication/LoginPage";
import { ResetPasswordPage } from "@/features/authentication/ResetPasswordPage";
import { ManagerDashboardPage } from "@/features/dashboard/ManagerDashboardPage";
import { OwnerDashboardPage } from "@/features/dashboard/OwnerDashboardPage";
import { EmployeeRequestsPage } from "@/features/employee-requests/EmployeeRequestsPage";
import { EmployeesPage } from "@/features/employees/EmployeesPage";
import { BusinessDetailPage } from "@/features/lenders/BusinessDetailPage";
import { LendersPage } from "@/features/lenders/LendersPage";
import { ManagersPage } from "@/features/managers/ManagersPage";
import { OrdersPage } from "@/features/orders/OrdersPage";
import { ProjectsPage } from "@/features/projects/ProjectsPage";
import { ReportsPage } from "@/features/reports/ReportsPage";
import { LabourAdvanceDetailPage } from "@/features/salaries/LabourAdvanceDetailPage";
import { SalariesPage } from "@/features/salaries/SalariesPage";
import { ActivityLogsPage } from "@/features/settings/ActivityLogsPage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { ProtectedRoute } from "@/routes/ProtectedRoute";
import { useAuthStore } from "@/stores/authStore";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

function RootRedirect() {
  const { profile, initialized, loading } = useAuthStore();
  if (!initialized || loading) return null;
  if (!profile) return <Navigate to="/login" replace />;
  return <Navigate to={profile.role === "owner" ? "/owner" : "/manager"} replace />;
}

export default function App() {
  const initialize = useAuthStore((s) => s.initialize);

  useEffect(() => {
    initialize();
  }, [initialize]);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<RootRedirect />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />

          {/* Owner Routes */}
          <Route element={<ProtectedRoute allowedRoles={["owner"]} />}>
            <Route path="/owner" element={<AppShell />}>
              <Route index element={<OwnerDashboardPage />} />
              <Route path="managers" element={<ManagersPage />} />
              <Route path="employees" element={<EmployeesPage />} />
              <Route path="attendance" element={<AttendancePage />} />
              <Route path="employee-requests" element={<EmployeeRequestsPage />} />
              <Route path="salaries" element={<SalariesPage />} />
              <Route path="salaries/advances/:employeeId" element={<LabourAdvanceDetailPage />} />
              <Route path="orders" element={<OrdersPage />} />
              <Route path="projects" element={<ProjectsPage />} />
              <Route path="accounts" element={<CompanyAccountsPage />} />
              <Route path="businesses" element={<LendersPage />} />
              <Route path="businesses/:businessId" element={<BusinessDetailPage />} />
              <Route path="lenders" element={<LendersPage />} />
              <Route path="lenders/:businessId" element={<BusinessDetailPage />} />
              <Route path="analytics" element={<FinancialAnalyticsPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="activity" element={<ActivityLogsPage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>
          </Route>

          {/* Manager Routes (strictly permission-gated; no financial routes) */}
          <Route element={<ProtectedRoute allowedRoles={["manager"]} />}>
            <Route path="/manager" element={<AppShell />}>
              <Route index element={<ManagerDashboardPage />} />
              <Route element={<ProtectedRoute requiredPermission="can_view_employees" />}>
                <Route path="employees" element={<EmployeesPage />} />
              </Route>
              <Route element={<ProtectedRoute requiredPermission="can_view_attendance" />}>
                <Route path="attendance" element={<AttendancePage />} />
              </Route>
              <Route element={<ProtectedRoute requiredPermission="can_submit_employee_requests" />}>
                <Route path="employee-requests" element={<EmployeeRequestsPage />} />
              </Route>
              <Route element={<ProtectedRoute requiredPermission="can_view_salaries" />}>
                <Route path="salaries" element={<SalariesPage />} />
                <Route path="salaries/advances/:employeeId" element={<LabourAdvanceDetailPage />} />
              </Route>
              <Route element={<ProtectedRoute requiredPermission="can_view_projects" />}>
                <Route path="orders" element={<OrdersPage />} />
                <Route path="projects" element={<ProjectsPage />} />
              </Route>
              <Route element={<ProtectedRoute requiredPermission="can_access_reports" />}>
                <Route path="reports" element={<ReportsPage />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<RootRedirect />} />
        </Routes>
      </BrowserRouter>
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}
