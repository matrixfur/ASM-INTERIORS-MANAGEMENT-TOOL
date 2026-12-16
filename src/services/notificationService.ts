import { supabase } from "@/lib/supabase";
import type { ActivityLog, AppNotification, CompanySettings } from "@/types/database";

export async function listNotifications(): Promise<AppNotification[]> {
  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) throw error;
  return (data ?? []) as AppNotification[];
}

export async function markNotificationRead(id: string) {
  const { error } = await supabase.from("notifications").update({ is_read: true }).eq("id", id);
  if (error) throw error;
}

export async function markAllNotificationsRead(ids: string[]) {
  if (ids.length === 0) return;
  const { error } = await supabase.from("notifications").update({ is_read: true }).in("id", ids);
  if (error) throw error;
}

export async function listActivityLogs(limit = 100): Promise<ActivityLog[]> {
  const { data, error } = await supabase
    .from("activity_logs")
    .select("*, actor:profiles!activity_logs_actor_id_fkey(id, full_name, email, role)")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data ?? []) as ActivityLog[];
}

export async function getCompanySettings(): Promise<CompanySettings | null> {
  const { data, error } = await supabase.from("company_settings").select("*").limit(1).maybeSingle();
  if (error) return null;
  return data as CompanySettings | null;
}

export async function updateCompanySettings(
  id: string,
  updates: Partial<
    Pick<
      CompanySettings,
      "company_name" | "app_name" | "logo_url" | "currency_code" | "address" | "phone" | "email" | "gst_number"
    >
  >
) {
  const { data, error } = await supabase
    .from("company_settings")
    .update(updates)
    .eq("id", id)
    .select("*")
    .single();

  if (error) throw error;
  return data as CompanySettings;
}

export async function uploadAttachment(file: File, folder: string): Promise<string> {
  const ext = file.name.split(".").pop() || "bin";
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from("asm-attachments").upload(path, file, {
    upsert: false,
  });
  if (error) throw error;
  const { data } = await supabase.storage.from("asm-attachments").createSignedUrl(path, 60 * 60 * 24 * 365);
  return data?.signedUrl || path;
}
