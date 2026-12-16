import { supabase } from "@/lib/supabase";
import type { ManagerPermissions, ManagerWithPermissions } from "@/types/database";

export async function listManagers(): Promise<ManagerWithPermissions[]> {
  const { data, error } = await supabase
    .from("profiles")
    .select("*, manager_permissions(*)")
    .eq("role", "manager")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as ManagerWithPermissions[];
}

async function invokeManagerFunction<T = Record<string, unknown>>(
  body: Record<string, unknown>,
  fallbackMessage: string
): Promise<T> {
  const { data, error } = await supabase.functions.invoke("manage-manager-account", {
    body,
  });

  if (error) {
    // Extract detailed JSON error from FunctionsHttpError when available
    const context = (error as { context?: Response }).context;
    if (context && typeof context.json === "function") {
      try {
        const parsed = (await context.json()) as { error?: string };
        if (parsed?.error) throw new Error(parsed.error);
      } catch (inner) {
        if (inner instanceof Error && inner.message && inner.message !== error.message) {
          throw inner;
        }
      }
    }
    if (error.message?.includes("Failed to send a request to the Edge Function")) {
      throw new Error(
        "Edge Function 'manage-manager-account' is not deployed or unreachable on Supabase yet. Deploy it first (see SETUP_GUIDE.md)."
      );
    }
    throw new Error(error.message || fallbackMessage);
  }

  if ((data as { error?: string } | null)?.error) {
    throw new Error((data as { error: string }).error);
  }
  return data as T;
}

export async function createManagerAccount(payload: {
  full_name: string;
  email: string;
  phone?: string;
  joining_date: string;
  password: string;
}) {
  return invokeManagerFunction(
    { action: "create", ...payload },
    "Failed to create manager account"
  );
}

export async function updateManagerProfile(
  managerId: string,
  updates: { full_name: string; phone?: string; joining_date: string }
) {
  const { error } = await supabase
    .from("profiles")
    .update({
      full_name: updates.full_name.trim(),
      phone: updates.phone?.trim() || null,
      joining_date: updates.joining_date,
    })
    .eq("id", managerId)
    .eq("role", "manager");

  if (error) throw error;
}

export async function setManagerAccountStatus(managerId: string, status: "active" | "inactive") {
  return invokeManagerFunction(
    { action: "update_status", manager_id: managerId, status },
    "Failed to update manager status"
  );
}

export async function resetManagerPassword(managerId: string, password: string) {
  return invokeManagerFunction(
    { action: "reset_password", manager_id: managerId, password },
    "Failed to reset manager password"
  );
}

export async function deleteManagerAccount(managerId: string) {
  return invokeManagerFunction<{ ok: boolean; archived?: boolean; message?: string }>(
    { action: "delete", manager_id: managerId },
    "Failed to delete manager account"
  );
}

export async function updateManagerPermissions(
  managerId: string,
  perms: Partial<Omit<ManagerPermissions, "manager_id" | "updated_at">>
) {
  const { error } = await supabase.from("manager_permissions").upsert(
    {
      manager_id: managerId,
      ...perms,
    },
    { onConflict: "manager_id" }
  );

  if (error) throw error;
}

export async function fetchManagerDetails(managerId: string) {
  const [projectsRes, activityRes] = await Promise.all([
    supabase
      .from("projects")
      .select("id, order_code, project_name, current_status, order_date, budget")
      .or(`assigned_manager_id.eq.${managerId},created_by.eq.${managerId}`)
      .order("created_at", { ascending: false }),
    supabase
      .from("activity_logs")
      .select("*")
      .eq("actor_id", managerId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  if (projectsRes.error) throw projectsRes.error;
  if (activityRes.error) throw activityRes.error;

  return {
    projects: projectsRes.data ?? [],
    activity: activityRes.data ?? [],
  };
}
