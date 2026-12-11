import { type JSX } from "react";
import { useTranslation } from "react-i18next";
import { GatewayState } from "@bridge/types";
import { useGatewayStatus } from "@/shared/model";

/**
 * Light mode's node status (design 1.5, B3): the CointMU server the app reads
 * from, its head block and how far it lags the best server; or that none
 * answers.
 * @returns The gateway status lines.
 */
function GatewayNodeStatus(): JSX.Element {
  const { t, i18n } = useTranslation(["node"]);
  const status = useGatewayStatus((state) => state.status);

  if (status === null || status.state === GatewayState.CONNECTING) {
    return (
      <p className="text-sm text-slate-300">
        {t("node:gateway.card.connecting")}
      </p>
    );
  }
  const { endpointId, head } = status;
  if (endpointId === null || head === null) {
    return (
      <div role="status">
        <p className="text-sm font-semibold text-amber-400">
          {t("node:gateway.card.noneTitle")}
        </p>
        <p className="text-xs text-slate-400 mt-1">
          {t("node:gateway.card.noneHint")}
        </p>
      </div>
    );
  }
  const numbers = new Intl.NumberFormat(i18n.language);
  return (
    <dl className="grid grid-cols-3 gap-4 text-sm">
      <div>
        <dt className="text-xs text-slate-400">
          {t("node:gateway.card.server")}
        </dt>
        <dd className="font-mono font-semibold text-slate-100 truncate">
          {endpointId}
        </dd>
      </div>
      <div>
        <dt className="text-xs text-slate-400">
          {t("node:gateway.card.headBlock")}
        </dt>
        <dd className="font-mono font-semibold text-slate-100">
          {numbers.format(head.block)}
        </dd>
      </div>
      <div>
        <dt className="text-xs text-slate-400">
          {t("node:gateway.card.lagBlocks")}
        </dt>
        <dd className="font-mono font-semibold text-slate-100">
          {numbers.format(head.lagBlocks)}
        </dd>
      </div>
    </dl>
  );
}

export { GatewayNodeStatus };
