import defaultAsmLogo from "@/assets/asm-logo.jpg";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  compact?: boolean;
  logoUrl?: string | null;
  inverse?: boolean;
  size?: "md" | "lg";
  className?: string;
}

export function BrandLogo({
  compact = false,
  logoUrl,
  inverse = false,
  size = "md",
  className,
}: BrandLogoProps) {
  const src = logoUrl || defaultAsmLogo;
  const boxSize = size === "lg" ? "h-12 w-12" : "h-10 w-10";

  return (
    <div className={cn("flex items-center gap-3 select-none", className)}>
      <div
        className={cn(
          "relative shrink-0 overflow-hidden rounded-xl border border-amber-400/30 bg-black shadow-sm",
          boxSize
        )}
      >
        <img
          src={src}
          alt="ASM INTERIORS Logo"
          className="h-full w-full object-cover object-center scale-[1.22]"
        />
      </div>

      {!compact && (
        <div className="min-w-0">
          <p
            className={cn(
              "text-sm font-bold tracking-wider leading-tight truncate",
              inverse ? "text-white" : "text-foreground"
            )}
          >
            ASM <span className={inverse ? "text-cobalt-400" : "text-cobalt-600"}>INTERIORS</span>
          </p>
          <p
            className={cn(
              "text-[10px] font-medium uppercase tracking-[0.16em] truncate",
              inverse ? "text-zinc-400" : "text-muted-foreground"
            )}
          >
            Business Suite
          </p>
        </div>
      )}
    </div>
  );
}
