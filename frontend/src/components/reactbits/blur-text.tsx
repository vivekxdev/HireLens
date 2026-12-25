"use client";

import * as React from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

interface BlurTextProps {
  text: string;
  className?: string;
  delay?: number;
  stepDelay?: number;
}

/**
 * React Bits–inspired crisp word-by-word entrance animation.
 * Keeps full accessible text inside a single semantic element (with screen
 * reader stability) and respects `MotionConfig reducedMotion="user"`.
 */
export function BlurText({
  text,
  className,
  delay = 0,
  stepDelay = 0.06,
}: BlurTextProps) {
  const words = text.split(" ");

  return (
    <span className={cn("inline", className)}>
      {words.map((word, index) => (
        <React.Fragment key={`${word}-${index}`}>
          <motion.span
            initial={{ opacity: 0, y: 10, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            transition={{
              duration: 0.42,
              delay: delay + index * stepDelay,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="inline-block will-change-transform"
          >
            {word}
          </motion.span>
          {index < words.length - 1 ? " " : null}
        </React.Fragment>
      ))}
    </span>
  );
}
