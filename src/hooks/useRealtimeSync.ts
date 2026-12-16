import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import { useAuthStore } from "@/stores/authStore";

export function useRealtimeSync() {
  const queryClient = useQueryClient();
  const profile = useAuthStore((s) => s.profile);

  useEffect(() => {
    if (!isSupabaseConfigured || !profile) return;

    const channel = supabase
      .channel(`asm-realtime-${profile.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "projects" },
        () => {
          queryClient.invalidateQueries({ queryKey: ["projects"] });
          queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
          queryClient.invalidateQueries({ queryKey: ["manager-dashboard"] });
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "project_updates" },
        () => {
          queryClient.invalidateQueries({ queryKey: ["project-updates"] });
          queryClient.invalidateQueries({ queryKey: ["projects"] });
          queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
          queryClient.invalidateQueries({ queryKey: ["manager-dashboard"] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "employee_requests" },
        () => {
          queryClient.invalidateQueries({ queryKey: ["employee-requests"] });
          queryClient.invalidateQueries({ queryKey: ["employees"] });
          queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
          queryClient.invalidateQueries({ queryKey: ["manager-dashboard"] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "employee_attendance" },
        () => {
          queryClient.invalidateQueries({ queryKey: ["attendance-day"] });
          queryClient.invalidateQueries({ queryKey: ["attendance-week"] });
          queryClient.invalidateQueries({ queryKey: ["attendance-month"] });
          queryClient.invalidateQueries({ queryKey: ["salary-overview"] });
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications" },
        (payload) => {
          const row = payload.new as {
            recipient_id?: string | null;
            recipient_role?: string | null;
            title?: string;
            message?: string;
          };
          const matchesUser = row.recipient_id === profile.id;
          const matchesRole = !row.recipient_id && row.recipient_role === profile.role;
          if (matchesUser || matchesRole) {
            queryClient.invalidateQueries({ queryKey: ["notifications"] });
            if (row.title) {
              toast.info(row.title, { description: row.message });
            }
          }
        }
      );

    if (profile.role === "owner") {
      channel
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "account_transactions" },
          () => {
            queryClient.invalidateQueries({ queryKey: ["account-transactions"] });
            queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
            queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
          }
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "lenders" },
          () => {
            queryClient.invalidateQueries({ queryKey: ["lenders"] });
            queryClient.invalidateQueries({ queryKey: ["owner-dashboard"] });
          }
        );
    }

    channel.subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile, queryClient]);
}
