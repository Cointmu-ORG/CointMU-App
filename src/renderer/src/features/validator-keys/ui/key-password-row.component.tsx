import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { useValidatorKey } from "../model/use-validator-key";

/**
 * Settings > Network: where the validator key's password is kept (N8), as a
 * file protects it less than the system keychain does.
 * @returns The row; nothing without a key.
 */
export function KeyPasswordRow(): JSX.Element | null {
  const { t } = useTranslation();
  const { result } = useValidatorKey();
  const key = result?.ok ? result.value.key : null;
  if (key === null) return null;
  return (
    <div className="p-4">
      <p className="text-sm font-bold text-slate-800 dark:text-gray-100">
        {t("settings:networkSettings.keyPassword.title")}
      </p>
      <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
        {t(`settings:networkSettings.keyPassword.${key.passwordStorage}`)}
      </p>
    </div>
  );
}
