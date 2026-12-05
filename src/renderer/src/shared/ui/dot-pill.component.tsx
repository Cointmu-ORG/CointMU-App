import type { JSX } from "react";
import { cn } from "@/shared/lib";

export type DotPillTone = "success" | "warning" | "danger" | "info" | "neutral";

interface DotPillProps {
  tone: DotPillTone;
  label: string;
  size?: "sm" | "md";
  className?: string;
}

const TONE_CLASSES: Record<DotPillTone, string> = {
  success:
    "border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-900/50 dark:bg-emerald-900/20",
  warning:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/50 dark:bg-amber-900/20",
  danger:
    "border-red-200 bg-red-50 text-red-600 dark:border-red-900/50 dark:bg-red-900/20",
  info: "border-blue-200 bg-blue-50 text-blue-600 dark:border-blue-900/50 dark:bg-blue-900/20",
  neutral:
    "border-slate-200 bg-slate-50 text-slate-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300",
};

const DOT_CLASSES: Record<DotPillTone, string> = {
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-red-500",
  info: "bg-blue-500",
  neutral: "bg-slate-400",
};

const SIZE_CLASSES = {
  sm: "gap-1.5 px-2.5 py-1 text-[11px]",
  md: "gap-2 px-4 py-2 text-xs",
} as const;

/**
 * A status label with a colored dot, as in the staking header and the
 * validator status pills. The label carries the meaning; color only repeats it.
 * @param props - Tone, label, size and extra classes.
 * @returns The pill.
 */
export function DotPill({
  tone,
  label,
  size = "md",
  className,
}: DotPillProps): JSX.Element {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border font-semibold",
        TONE_CLASSES[tone],
        SIZE_CLASSES[size],
        className,
      )}
    >
      <span
        className={cn("w-1.5 h-1.5 rounded-full", DOT_CLASSES[tone])}
        aria-hidden="true"
      />
      {label}
    </span>
  );
}
