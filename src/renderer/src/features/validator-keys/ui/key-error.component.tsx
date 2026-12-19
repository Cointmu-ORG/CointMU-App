import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import type { ValidatorKeyErrorCode } from "@bridge/validator-keys";

/**
 * @param props - Why main refused a command; null shows nothing.
 * @returns The announced error text.
 */
export function KeyError({
  code,
}: {
  code: ValidatorKeyErrorCode | null;
}): JSX.Element | null {
  const { t } = useTranslation(["staking"]);
  if (code === null) return null;
  return (
    <p
      role="alert"
      className="text-sm font-medium text-red-600 dark:text-red-400"
    >
      {t(`staking:keys.error.${code}`)}
    </p>
  );
}
