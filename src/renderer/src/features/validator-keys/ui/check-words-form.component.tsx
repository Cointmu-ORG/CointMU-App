import { useId, useState, type FormEvent, type JSX } from "react";
import { useTranslation } from "react-i18next";
import type { ValidatorKeyErrorCode } from "@bridge/validator-keys";
import { DIALOG_BUTTON_CLASS, SettingsDialog } from "@/shared/ui";
import { KeyError } from "./key-error.component";
import { FIELD_CLASS, LABEL_CLASS } from "./field.constants";

interface CheckWordsFormProps {
  /** Zero-based positions of the words to type back. */
  positions: readonly number[];
  onCreated: () => void;
  onCancel: () => void;
}

/**
 * The 3-word check: main compares the words and only then writes the key.
 * @param props - The asked positions and what to do next.
 * @returns The dialog.
 */
export function CheckWordsForm({
  positions,
  onCreated,
  onCancel,
}: CheckWordsFormProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const formId = useId();
  const [answers, setAnswers] = useState<readonly string[]>(() =>
    positions.map(() => ""),
  );
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<ValidatorKeyErrorCode | null>(null);
  const isComplete = answers.every((word) => word.trim() !== "");

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setIsBusy(true);
    const result = await window.api.validatorKeys.confirmCreate(answers);
    setIsBusy(false);
    if (result.ok) onCreated();
    else setError(result.code);
  };

  return (
    <SettingsDialog
      title={t("staking:keys.checkTitle")}
      actions={
        <>
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.secondary}
            disabled={isBusy}
            onClick={onCancel}
          >
            {t("staking:keys.cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={isBusy || !isComplete}
            className={`${DIALOG_BUTTON_CLASS.primary} disabled:opacity-50`}
          >
            {t("staking:keys.checkAction")}
          </button>
        </>
      }
    >
      <p>{t("staking:keys.checkBody")}</p>
      <form
        id={formId}
        onSubmit={(event) => void handleSubmit(event)}
        className="space-y-3"
      >
        {positions.map((position, i) => (
          <label key={position} className="block">
            <span className={LABEL_CLASS}>
              {t("staking:keys.wordLabel", { position: position + 1 })}
            </span>
            <input
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={32}
              value={answers[i]}
              onChange={(event) =>
                setAnswers(answers.with(i, event.target.value))
              }
              className={FIELD_CLASS}
            />
          </label>
        ))}
      </form>
      <KeyError code={error} />
    </SettingsDialog>
  );
}
