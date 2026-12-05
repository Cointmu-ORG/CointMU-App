import type { JSX } from "react";
import { useTranslation } from "react-i18next";

/**
 * Amber chip for a value the network has not decided yet (staking spec
 * D1–D17 and chain parameters still open). Never a made-up number.
 * @returns The localized "To be announced" chip.
 */
export function TbaChip(): JSX.Element {
  const { t } = useTranslation(["common"]);
  return (
    <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-amber-300 bg-amber-100 text-[10px] font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
      {t("common:toBeAnnounced")}
    </span>
  );
}
