import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { Notice } from "@/shared/ui";

/**
 * Running a validator from the app is beta in 2.0 (design 9.4, R2). Shown
 * before the user commits: at key creation or import, and at the deposit.
 * @returns The warning.
 */
export function ValidatorBetaNotice(): JSX.Element {
  const { t } = useTranslation(["staking"]);
  return (
    <Notice tone="warning" title={t("staking:beta.title")}>
      {t("staking:beta.body")}
    </Notice>
  );
}
