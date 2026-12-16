import { useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { GatewayState, type GatewayStatus } from "@bridge/types";
import { formatDateTime } from "@/shared/lib";
import { useGatewayStatus, useIsFullNodeMode } from "@/shared/model";
import { retryGateways } from "../api/gateway.service";
import { ACTION_BUTTON, TONE_ATTENTION, TONE_WARNING } from "./banner-styles";
import { FullNodeModeAction } from "./full-node-mode-action.component";
import { MismatchBanner } from "./mismatch-banner.component";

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
 * @param isFull - True in full mode, whose text offers no switch to it.
 * @returns The i18n key and its values for the banner text.
 */
function messageOf(
  status: GatewayStatus,
  locale: string,
  isFull: boolean,
): { key: string; time?: string } {
  if (status.state === GatewayState.UNREACHABLE && isFull) {
    return { key: "node:gateway.banner.unreachableFullMode" };
  }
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
 * unreachable (campus network only, R20; light mode offers full node mode),
 * lost, or on another network. Otherwise a cross-check mismatch (design 1.3)
 * shows until dismissed.
 * @returns The banner, or null while connected or connecting with no mismatch.
 */
export function GatewayBanner(): JSX.Element | null {
  const { t, i18n } = useTranslation(["node"]);
  const status = useGatewayStatus((state) => state.status);
  const setStatus = useGatewayStatus((state) => state.setStatus);
  const isFull = useIsFullNodeMode();
  const [isRetrying, setIsRetrying] = useState(false);
  if (status === null) return null;
  // A failure banner says more than a mismatch; the mismatch waits for it.
  if (!BANNER_STATES.has(status.state)) {
    return status.mismatch === null ? null : (
      <MismatchBanner mismatch={status.mismatch} />
    );
  }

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
  const message = messageOf(status, i18n.language, isFull);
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
      {/* Doc 1.4 first row: no gateway answered in this run. */}
      {status.state === GatewayState.UNREACHABLE && !isFull && (
        <FullNodeModeAction />
      )}
    </div>
  );
}
