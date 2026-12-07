import { useTranslation } from "react-i18next";
import {
  isStaleStatus,
  useGatewayStatus,
  writeBlockKeyOf,
} from "./gateway-status";
import { formatDateTime } from "../lib/time.util";

/**
 * Why send, deposit, stake and every other write are off (design 1.4).
 * @returns The reason to show on the button, or null when writes may go out.
 */
export function useWriteBlockReason(): string | null {
  const { t } = useTranslation(["node"]);
  const key = useGatewayStatus((state) => writeBlockKeyOf(state.status));
  return key === null ? null : t(key);
}

interface BalanceFreshness {
  /** True when balances are from before the gateways failed: grey them. */
  readonly isStale: boolean;
  /** When stale, the text saying when they were read; else null. */
  readonly caption: string | null;
}

/** @returns Whether balances on screen are out of date, and since when. */
export function useBalanceFreshness(): BalanceFreshness {
  const { t, i18n } = useTranslation(["node"]);
  const status = useGatewayStatus((state) => state.status);
  if (status === null || !isStaleStatus(status)) {
    return { isStale: false, caption: null };
  }
  const caption =
    status.lastOkAtMs === null
      ? t("node:gateway.balanceNotRead")
      : t("node:gateway.balanceReadAt", {
          time: formatDateTime(status.lastOkAtMs, i18n.language),
        });
  return { isStale: true, caption };
}
