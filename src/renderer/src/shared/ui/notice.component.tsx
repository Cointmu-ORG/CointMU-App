import type { JSX, ReactNode } from "react";
import { CircleCheck, Info, ShieldAlert, TriangleAlert } from "lucide-react";
import { cn } from "@/shared/lib";

export type NoticeTone = "info" | "warning" | "danger" | "success";

interface NoticeProps {
  tone: NoticeTone;
  title: ReactNode;
  children?: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<NoticeTone, string> = {
  info: "bg-blue-50 border-blue-200 text-blue-800 dark:bg-blue-900/20 dark:border-blue-900/50 dark:text-blue-300",
  warning:
    "bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-900/20 dark:border-amber-900/50 dark:text-amber-300",
  danger:
    "bg-red-50 border-red-200 text-red-700 dark:bg-red-900/20 dark:border-red-900/50 dark:text-red-300",
  success:
    "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-900/20 dark:border-emerald-900/50 dark:text-emerald-300",
};

const ICONS: Record<NoticeTone, typeof Info> = {
  info: Info,
  warning: TriangleAlert,
  danger: ShieldAlert,
  success: CircleCheck,
};

/**
 * Inline message box with a tone icon, a bold title and a body explaining
 * what happened and what to do. Warning and danger tones are announced.
 * @param props - Tone, title, body and extra classes.
 * @returns The notice.
 */
export function Notice({
  tone,
  title,
  children,
  className,
}: NoticeProps): JSX.Element {
  const Icon = ICONS[tone];
  const isUrgent = tone === "warning" || tone === "danger";
  return (
    <div
      role={isUrgent ? "alert" : "status"}
      className={cn(
        "flex gap-3 rounded-xl border px-4 py-3.5",
        TONE_CLASSES[tone],
        className,
      )}
    >
      <Icon className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-semibold">{title}</p>
        {children && <div className="text-sm leading-relaxed">{children}</div>}
      </div>
    </div>
  );
}
