import { type JSX } from "react";
import { useTranslation } from "react-i18next";
import type { ServerReachability } from "@bridge/types";
import { useServerReachability } from "../lib/server-reachability.hook";

const STATUS: Record<ServerReachability, { key: string; dot: string }> = {
  reachable: {
    key: "common:servers.statusReachable",
    dot: "bg-emerald-500 animate-pulse",
  },
  unreachable: { key: "common:servers.statusUnreachable", dot: "bg-red-500" },
  unknown: { key: "common:servers.statusChecking", dot: "bg-slate-400" },
};

/**
 * One-line status of the CointMU servers the app reads from.
 * @returns The status pill.
 */
export function ServerStatus(): JSX.Element {
  const { t } = useTranslation("common");
  const { key, dot } = STATUS[useServerReachability()];

  return (
    <div
      role="status"
      className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-gray-900 border border-slate-100 dark:border-gray-800"
    >
      <div className={`w-2 h-2 rounded-full ${dot}`} aria-hidden="true" />
      <span className="text-[11px] font-medium text-slate-600">{t(key)}</span>
    </div>
  );
}
