import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface StatCardProps {
  label: string;
  value: string | number;
  icon: LucideIcon;
  hint?: string;
  tone?: "default" | "gold" | "success" | "warning" | "danger";
  featured?: boolean;
  sparkline?: number[];
}

const TONE_MAP = {
  default: "text-foreground bg-muted border-border",
  gold: "text-cobalt-600 bg-cobalt-600/10 border-cobalt-600/20 dark:text-cobalt-400",
  success: "text-emerald-600 bg-emerald-50 border-emerald-200/70 dark:text-emerald-400 dark:bg-emerald-500/15 dark:border-emerald-500/25",
  warning: "text-amber-600 bg-amber-50 border-amber-200/70 dark:text-amber-400 dark:bg-amber-500/15 dark:border-amber-500/25",
  danger: "text-red-600 bg-red-50 border-red-200/70 dark:text-red-400 dark:bg-red-500/15 dark:border-red-500/25",
};

export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  tone = "gold",
  featured = false,
}: StatCardProps) {
  return (
    <Card
      className={cn(
        "rounded-2xl transition-all",
        featured
          ? "border-cobalt-600 bg-cobalt-600 text-white shadow-md shadow-cobalt-600/20"
          : "hover:border-cobalt-600/40"
      )}
    >
      <CardContent className="flex items-center gap-3.5 p-4">
        <div
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border",
            featured
              ? "border-white/35 bg-white/15 text-white"
              : TONE_MAP[tone]
          )}
        >
          <Icon className="h-5 w-5" />
        </div>

        <div className="min-w-0 flex-1">
          <p
            className={cn(
              "text-xs font-medium truncate",
              featured ? "text-blue-100" : "text-muted-foreground"
            )}
          >
            {label}
          </p>
          <p
            className={cn(
              "mt-0.5 text-xl font-bold tracking-tight truncate",
              featured ? "text-white" : "text-foreground"
            )}
          >
            {value}
          </p>
          {hint ? (
            <p
              className={cn(
                "mt-0.5 text-[11px] truncate",
                featured ? "text-blue-100/90" : "text-muted-foreground"
              )}
            >
              {hint}
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
