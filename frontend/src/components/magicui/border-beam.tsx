import * as React from "react";
import { cn } from "@/lib/utils";

interface BorderBeamProps {
  className?: string;
  size?: number;
  duration?: number;
  borderWidth?: number;
  colorFrom?: string;
  colorTo?: string;
  delay?: number;
}

/**
 * Magic UI–inspired traveling hairline border highlight.
 * Uses pure CSS offset-path animation (GPU-composited) and automatically
 * pauses under `prefers-reduced-motion: reduce`.
 */
export function BorderBeam({
  className,
  size = 200,
  duration = 12,
  borderWidth = 1.5,
  colorFrom = "#4f46e5",
  colorTo = "#818cf8",
  delay = 0,
}: BorderBeamProps) {
  return (
    <div
      aria-hidden="true"
      style={
        {
          "--hl-beam-size": `${size}px`,
          "--hl-beam-duration": `${duration}s`,
          "--hl-beam-border-width": `${borderWidth}px`,
          "--hl-beam-color-from": colorFrom,
          "--hl-beam-color-to": colorTo,
          "--hl-beam-delay": `-${delay}s`,
        } as React.CSSProperties
      }
      className={cn(
        "hl-border-beam pointer-events-none absolute inset-0 rounded-[inherit]",
        className
      )}
    />
  );
}
