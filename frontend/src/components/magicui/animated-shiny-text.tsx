import * as React from "react";
import { cn } from "@/lib/utils";

interface AnimatedShinyTextProps extends React.HTMLAttributes<HTMLSpanElement> {
  children: React.ReactNode;
}

/**
 * Magic UI–inspired subtle metallic sheen for compact hero eyebrow labels.
 */
export function AnimatedShinyText({
  children,
  className,
  ...props
}: AnimatedShinyTextProps) {
  return (
    <span
      className={cn(
        "hl-shiny-text inline-block bg-gradient-to-r from-slate-700 via-brand-600 to-slate-700 bg-[length:220%_100%] bg-clip-text text-transparent",
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}
