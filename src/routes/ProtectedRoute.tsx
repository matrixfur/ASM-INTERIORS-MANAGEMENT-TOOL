import { Navigate, Outlet } from "react-router-dom";
import { useAuthStore } from "@/stores/authStore";
import type { ManagerPermissions, UserRole } from "@/types/database";
import { BrandLogo } from "@/components/layout/BrandLogo";

interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
  requiredPermission?: keyof Omit<ManagerPermissions, "manager_id" | "updated_at">;
}

export function ProtectedRoute({ allowedRoles, requiredPermission }: ProtectedRouteProps) {
  const { session, profile, loading, initialized, hasPermission } = useAuthStore();

  if (!initialized || loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background">
        <BrandLogo />
        <p className="text-xs text-muted-foreground">Verifying ASM INTERIORS session...</p>
      </div>
    );
  }

  if (!session || !profile) {
    return <Navigate to="/login" replace />;
  }

  if (profile.status !== "active") {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(profile.role)) {
    return <Navigate to={profile.role === "owner" ? "/owner" : "/manager"} replace />;
  }

  if (requiredPermission && !hasPermission(requiredPermission)) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center rounded-xl border border-border bg-card p-8 text-center">
        <h2 className="text-lg font-semibold text-foreground">Access Restricted</h2>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          You do not currently have permission to view this module. Contact the ASM INTERIORS Owner to request access.
        </p>
      </div>
    );
  }

  return <Outlet />;
}
