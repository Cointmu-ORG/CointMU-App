import { useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import type { ValidatorKeyErrorCode } from "@bridge/validator-keys";
import { Button } from "@/shared/ui";
import { KeyError } from "./key-error.component";

/**
 * Saves the key's EIP-3076 signing history to a file the user picks.
 * @returns The button, what the file is for, and the outcome.
 */
export function ExportSlashing(): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const [isBusy, setIsBusy] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [error, setError] = useState<ValidatorKeyErrorCode | null>(null);

  const save = async (): Promise<void> => {
    setIsBusy(true);
    setIsSaved(false);
    const result = await window.api.validatorKeys.exportSlashing({
      title: t("staking:keys.exportAction"),
      filterName: "JSON",
    });
    setIsBusy(false);
    setIsSaved(result.ok && result.value);
    setError(result.ok ? null : result.code);
  };

  return (
    <div className="space-y-2">
      <Button
        variant="secondary"
        size="sm"
        disabled={isBusy}
        onClick={() => void save()}
      >
        {t("staking:keys.exportAction")}
      </Button>
      <p className="text-xs text-slate-500 dark:text-gray-400">
        {t("staking:keys.exportHint")}
      </p>
      {isSaved && (
        <p
          role="status"
          className="text-sm font-medium text-emerald-700 dark:text-emerald-400"
        >
          {t("staking:keys.exported")}
        </p>
      )}
      <KeyError code={error} />
    </div>
  );
}
