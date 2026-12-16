import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary/15 text-primary",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        success: "border-emerald-500/25 bg-emerald-500/15 text-emerald-500 dark:text-emerald-400",
        warning: "border-amber-500/25 bg-amber-500/15 text-amber-600 dark:text-amber-400",
        destructive: "border-red-500/25 bg-red-500/15 text-red-600 dark:text-red-400",
        info: "border-sky-500/25 bg-sky-500/15 text-sky-600 dark:text-sky-400",
        outline: "border-border text-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}
