import { useMemo, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Briefcase,
  Building2,
  CalendarCheck2,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  UserCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/layout/BrandLogo";
import { NotificationMenu } from "@/components/layout/NotificationMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuthStore } from "@/stores/authStore";
import { useThemeStore } from "@/stores/themeStore";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { getCompanySettings } from "@/services/notificationService";
import { cn, getInitials } from "@/lib/utils";
import type { ManagerPermissions } from "@/types/database";

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: keyof Omit<ManagerPermissions, "manager_id" | "updated_at">;
}

export function AppShell() {
  useRealtimeSync();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const navigate = useNavigate();

  const { profile, signOut, hasPermission } = useAuthStore();
  const { theme, toggleTheme } = useThemeStore();

  const { data: settings } = useQuery({
    queryKey: ["company-settings"],
    queryFn: getCompanySettings,
  });

  const isOwner = profile?.role === "owner";

  const navItems: NavItem[] = useMemo(() => {
    if (isOwner) {
      return [
        { label: "Dashboard", to: "/owner", icon: LayoutDashboard },
        { label: "Analytics", to: "/owner/analytics", icon: BarChart3 },
        { label: "Orders", to: "/owner/orders", icon: ClipboardList },
        { label: "Projects", to: "/owner/projects", icon: FolderKanban },
        { label: "Managers", to: "/owner/managers", icon: ShieldCheck },
        { label: "Employees", to: "/owner/employees", icon: Users },
        { label: "Attendance", to: "/owner/attendance", icon: CalendarCheck2 },
        { label: "Requests", to: "/owner/employee-requests", icon: UserCheck },
        { label: "Salaries", to: "/owner/salaries", icon: Wallet },
        { label: "Accounts", to: "/owner/accounts", icon: Building2 },
        { label: "Businesses", to: "/owner/businesses", icon: CreditCard },
        { label: "Reports", to: "/owner/reports", icon: FileSpreadsheet },
        { label: "Activity", to: "/owner/activity", icon: Activity },
        { label: "Settings", to: "/owner/settings", icon: Settings },
      ];
    }

    const items: NavItem[] = [
      { label: "Dashboard", to: "/manager", icon: LayoutDashboard },
    ];
    if (hasPermission("can_view_employees")) {
      items.push({ label: "Employees", to: "/manager/employees", icon: Users });
    }
    if (hasPermission("can_view_attendance") || hasPermission("can_mark_attendance")) {
      items.push({ label: "Attendance", to: "/manager/attendance", icon: CalendarCheck2 });
    }
    if (hasPermission("can_submit_employee_requests")) {
      items.push({ label: "Requests", to: "/manager/employee-requests", icon: UserCheck });
    }
    if (hasPermission("can_view_salaries")) {
      items.push({ label: "Salaries", to: "/manager/salaries", icon: Wallet });
    }
    if (hasPermission("can_create_projects") || hasPermission("can_view_projects")) {
      items.push({ label: "Orders", to: "/manager/orders", icon: ClipboardList });
      items.push({ label: "Projects", to: "/manager/projects", icon: Briefcase });
    }
    if (hasPermission("can_access_reports")) {
      items.push({ label: "Reports", to: "/manager/reports", icon: FileSpreadsheet });
    }
    return items;
  }, [isOwner, hasPermission]);

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    if (!q) return;
    const base = isOwner ? "/owner" : "/manager";
    navigate(`${base}/projects?q=${encodeURIComponent(q)}`);
  };

  const handleLogout = async () => {
    await signOut();
    navigate("/login", { replace: true });
  };

  const SidebarLinks = (
    <div className="flex h-full flex-col justify-between bg-obsidian-950 text-zinc-200">
      <div>
        <div className="flex items-center justify-between px-5 py-6">
          <BrandLogo logoUrl={settings?.logo_url} inverse />
          <Button
            variant="ghost"
            size="icon"
            className="text-zinc-400 hover:bg-obsidian-800 hover:text-white lg:hidden"
            onClick={() => setMobileOpen(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="px-3 py-1">
          <nav className="space-y-1">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/owner" || item.to === "/manager"}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-3 rounded-full px-4 py-2.5 text-xs font-medium transition-all",
                    isActive
                      ? "bg-cobalt-600 text-white shadow-md shadow-cobalt-600/30"
                      : "text-zinc-400 hover:bg-obsidian-850 hover:text-white"
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <item.icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        isActive ? "text-white" : "text-zinc-400"
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        </div>
      </div>

      <div className="p-4">
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-cobalt-600 px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-white shadow-md shadow-cobalt-600/30 transition hover:bg-cobalt-500"
        >
          <LogOut className="h-3.5 w-3.5" />
          Logout
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Jet Black Left Sidebar */}
      <aside className="hidden w-60 shrink-0 bg-obsidian-950 lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{SidebarLinks}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 bg-obsidian-950">{SidebarLinks}</aside>
        </div>
      )}

      {/* Right Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col bg-background">
        {/* Floating Electric Cobalt Blue Top Navigation Bar */}
        <div className="sticky top-0 z-30 bg-background/85 px-4 pt-4 pb-2 backdrop-blur-sm lg:px-6">
          <header className="flex h-14 items-center justify-between gap-3 rounded-2xl bg-cobalt-600 px-4 text-white shadow-md shadow-cobalt-600/20 lg:px-5">
            <div className="flex items-center gap-3 flex-1">
              <Button
                variant="ghost"
                size="icon"
                className="text-white hover:bg-white/15 lg:hidden"
                onClick={() => setMobileOpen(true)}
                aria-label="Open menu"
              >
                <Menu className="h-4 w-4" />
              </Button>

              <form onSubmit={handleGlobalSearch} className="relative hidden sm:block w-full max-w-xs">
                <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-white/80" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search orders, projects..."
                  className="h-9 rounded-full border-white/45 bg-white/10 pl-10 text-xs text-white placeholder:text-blue-100/80 focus-visible:ring-white/60"
                />
              </form>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle light/dark mode"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white transition hover:bg-white/20"
              >
                {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              <div className="[&_button]:h-8 [&_button]:w-8 [&_button]:rounded-full [&_button]:border-white/25 [&_button]:bg-white/10 [&_button]:text-white [&_button]:hover:bg-white/20">
                <NotificationMenu />
              </div>

              <div className="hidden h-6 w-px bg-white/25 sm:block" />

              <div className="flex items-center gap-2.5">
                <div className="hidden text-right leading-tight sm:block">
                  <p className="text-xs font-bold uppercase tracking-wide text-white truncate max-w-[140px]">
                    {profile?.full_name}
                  </p>
                  <p className="text-[10px] uppercase tracking-wider text-blue-100">
                    {profile?.role}
                  </p>
                </div>
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-white/80 bg-obsidian-950 text-[11px] font-bold text-white">
                  {getInitials(profile?.full_name)}
                </div>
              </div>
            </div>
          </header>
        </div>

        <main className="flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
