import { useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { GatewayState, type GatewayStatus } from "@bridge/types";
import { formatDateTime } from "@/shared/lib";
import { useGatewayStatus } from "@/shared/model";
import { retryGateways } from "../api/gateway.service";

const TONE_ATTENTION =
  "bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-200 dark:border-red-900";
const TONE_WARNING =
  "bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-100 dark:border-amber-900";
const ACTION_BUTTON =
  "px-3 py-1 rounded-md border border-current font-medium hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current";

// Design 1.4: only these states show a banner; connecting shows none.
const RETRY_STATES: ReadonlySet<GatewayState> = new Set([
  GatewayState.UNREACHABLE,
  GatewayState.LOST,
]);
const BANNER_STATES: ReadonlySet<GatewayState> = new Set([
  ...RETRY_STATES,
  GatewayState.WRONG_CHAIN,
]);

/**
 * @param status - A banner state's status.
 * @param locale - The UI language.
 * @returns The i18n key and its values for the banner text.
 */
function messageOf(
  status: GatewayStatus,
  locale: string,
): { key: string; time?: string } {
  if (status.state === GatewayState.LOST && status.lastOkAtMs !== null) {
    return {
      key: "node:gateway.banner.lost",
      time: formatDateTime(status.lastOkAtMs, locale),
    };
  }
  if (status.state === GatewayState.LOST) {
    return { key: "node:gateway.banner.lostNoTime" };
  }
  return { key: `node:gateway.banner.${status.state}` };
}

/**
 * Full-width banner of a devnet session whose gateways fail (design 1.4):
 * unreachable (campus or ZeroTier only), lost, or on another network. The
 * full node mode button waits for phase 10.
 * @returns The banner, or null while a gateway is connected or connecting.
 */
export function GatewayBanner(): JSX.Element | null {
  const { t, i18n } = useTranslation(["node"]);
  const status = useGatewayStatus((state) => state.status);
  const setStatus = useGatewayStatus((state) => state.setStatus);
  const [isRetrying, setIsRetrying] = useState(false);
  if (status === null || !BANNER_STATES.has(status.state)) return null;

  const retry = async (): Promise<void> => {
    setIsRetrying(true);
    try {
      setStatus(await retryGateways());
    } catch (err) {
      console.error("[gateway] Retry failed", err);
    } finally {
      setIsRetrying(false);
    }
  };
  const message = messageOf(status, i18n.language);
  const tone =
    status.state === GatewayState.WRONG_CHAIN ? TONE_ATTENTION : TONE_WARNING;

  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm border-b shrink-0 ${tone}`}
    >
      <p className="flex-1 min-w-0 font-medium">
        {t(message.key, { time: message.time })}
      </p>
      {RETRY_STATES.has(status.state) && (
        <button
          type="button"
          onClick={() => void retry()}
          disabled={isRetrying}
          className={ACTION_BUTTON}
        >
          {isRetrying ? t("node:gateway.retrying") : t("node:gateway.retry")}
        </button>
      )}
    </div>
  );
}
