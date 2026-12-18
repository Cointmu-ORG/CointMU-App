import { type JSX, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CloudOff } from "lucide-react";
import { useServerReachability } from "../lib/server-reachability.hook";

interface ServersUnreachableProps {
  readonly children: ReactNode;
}

/**
 * Shows its children while the CointMU servers answer (or before the first
 * answer), and a full-width hint when none does. The app keeps polling, so
 * the page comes back on its own once a server answers.
 * @param props - The page to show while the servers answer.
 * @returns The page or the unreachable state.
 */
export function ServersUnreachable({
  children,
}: ServersUnreachableProps): JSX.Element {
  const { t } = useTranslation("common");
  const state = useServerReachability();
  if (state !== "unreachable") return <>{children}</>;

  return (
    <div
      role="alert"
      className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center"
    >
      <CloudOff className="h-10 w-10 text-slate-400" aria-hidden="true" />
      <h2 className="text-lg font-semibold text-slate-800 dark:text-gray-100">
        {t("common:servers.unreachableTitle")}
      </h2>
      <p className="max-w-md text-sm text-slate-600 dark:text-gray-400">
        {t("common:servers.unreachableBody")}
      </p>
    </div>
  );
}
