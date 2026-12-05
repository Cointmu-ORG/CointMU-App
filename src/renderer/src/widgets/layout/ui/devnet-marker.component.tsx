import type { JSX } from "react";
import { useTranslation } from "react-i18next";

/**
 * @returns The devnet chain id in a dev-only devnet session, else null.
 */
export function readDevnetChainId(): number | null {
  return window.systemInfo?.devnetChainId ?? null;
}

/**
 * Permanent "DEVNET <chain id>" tag in the title bar of a devnet session, so
 * it is never taken for mainnet. Renders nothing in a normal session.
 * @returns The tag, or null.
 */
export function DevnetMarker(): JSX.Element | null {
  const { t } = useTranslation(["common"]);
  const chainId = readDevnetChainId();
  if (chainId === null) return null;
  return (
    <span
      title={t("common:devnet.hint")}
      className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold tracking-wider text-white bg-amber-700"
    >
      {t("common:devnet.marker", { chainId })}
    </span>
  );
}
