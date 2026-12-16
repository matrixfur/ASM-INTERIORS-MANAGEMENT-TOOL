import { create } from "zustand";
import type { Session } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import type { ManagerPermissions, Profile } from "@/types/database";

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  permissions: ManagerPermissions | null;
  loading: boolean;
  initialized: boolean;
  authError: string | null;
  initialize: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  hasPermission: (key: keyof Omit<ManagerPermissions, "manager_id" | "updated_at">) => boolean;
}

const RESTRICTED_PERMISSIONS: ManagerPermissions = {
  manager_id: "",
  can_view_employees: false,
  can_submit_employee_requests: false,
  can_view_salaries: false,
  can_manage_salaries: false,
  can_create_projects: false,
  can_edit_projects: false,
  can_view_projects: false,
  can_assign_employees: false,
  can_access_reports: false,
  can_view_attendance: false,
  can_mark_attendance: false,
  updated_at: "",
};

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  profile: null,
  permissions: null,
  loading: true,
  initialized: false,
  authError: null,

  initialize: async () => {
    if (!isSupabaseConfigured) {
      set({ loading: false, initialized: true, authError: null });
      return;
    }

    set({ loading: true });
    const {
      data: { session },
    } = await supabase.auth.getSession();

    set({ session });
    if (session?.user) {
      await get().refreshProfile();
    } else {
      set({ profile: null, permissions: null });
    }

    supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      set({ session: nextSession });
      if (nextSession?.user) {
        await get().refreshProfile();
      } else {
        set({ profile: null, permissions: null, loading: false });
      }
    });

    set({ loading: false, initialized: true });
  },

  refreshProfile: async () => {
    const user = get().session?.user;
    if (!user) {
      set({ profile: null, permissions: null });
      return;
    }

    const { data: profile, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .single();

    if (error || !profile) {
      set({
        profile: null,
        permissions: null,
        authError: "Your profile is not provisioned yet. Contact the Owner.",
      });
      return;
    }

    if (profile.status !== "active") {
      await supabase.auth.signOut();
      set({
        session: null,
        profile: null,
        permissions: null,
        authError: "Your account has been deactivated. Please contact the ASM INTERIORS Owner.",
      });
      return;
    }

    if (profile.role === "manager") {
      const { data: perms } = await supabase
        .from("manager_permissions")
        .select("*")
        .eq("manager_id", profile.id)
        .maybeSingle();

      set({
        profile: profile as Profile,
        permissions: (perms as ManagerPermissions) ?? {
          ...RESTRICTED_PERMISSIONS,
          manager_id: profile.id,
        },
        authError: null,
      });
    } else {
      set({
        profile: profile as Profile,
        permissions: null,
        authError: null,
      });
    }
  },

  signIn: async (email, password) => {
    set({ loading: true, authError: null });
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    if (error) {
      set({ loading: false, authError: error.message });
      throw error;
    }

    set({ session: data.session });
    await get().refreshProfile();
    set({ loading: false });
  },

  signOut: async () => {
    await supabase.auth.signOut();
    set({ session: null, profile: null, permissions: null, authError: null });
  },

  hasPermission: (key) => {
    const { profile, permissions } = get();
    if (!profile || profile.status !== "active") return false;
    if (profile.role === "owner") return true;
    if (!permissions) return false;
    if (key === "can_view_salaries") {
      return permissions.can_view_salaries || permissions.can_manage_salaries;
    }
    if (key === "can_view_attendance") {
      return permissions.can_view_attendance || permissions.can_mark_attendance;
    }
    if (key === "can_view_projects") {
      return (
        permissions.can_view_projects ||
        permissions.can_create_projects ||
        permissions.can_edit_projects
      );
    }
    return Boolean(permissions[key]);
  },
}));
