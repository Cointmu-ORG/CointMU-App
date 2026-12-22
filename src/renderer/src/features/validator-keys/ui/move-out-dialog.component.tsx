import { useId, useState, type FormEvent, type JSX } from "react";
import { useTranslation } from "react-i18next";
import type { ValidatorKeyErrorCode } from "@bridge/validator-keys";
import { DIALOG_BUTTON_CLASS, Notice, SettingsDialog } from "@/shared/ui";
import { FIELD_CLASS, LABEL_CLASS } from "./field.constants";
import { KeyError } from "./key-error.component";

/** Main refuses shorter ones with PASSWORD_TOO_SHORT too. */
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 1024;

function PasswordField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}): JSX.Element {
  return (
    <label className="block">
      <span className={LABEL_CLASS}>{label}</span>
      <input
        type="password"
        autoComplete="new-password"
        maxLength={MAX_PASSWORD_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={FIELD_CLASS}
      />
    </label>
  );
}

/** @returns The hint key for what still blocks the form, or null. */
function passwordProblem(password: string, repeat: string): string | null {
  if (password === "") return null;
  if (password.length < MIN_PASSWORD_LENGTH) return "staking:moveOut.tooShort";
  if (repeat !== password) return "staking:moveOut.mismatch";
  return null;
}

/**
 * Moves the key to another install (L12): main takes it out of Nimbus and
 * writes the keystore, encrypted with this password, and its slashing file.
 * @param props.onClose - Called after the files were written, or on cancel.
 * @returns The dialog.
 */
export function MoveOutDialog({
  onClose,
}: {
  onClose: () => void;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const formId = useId();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [isNotWritten, setIsNotWritten] = useState(false);
  const [error, setError] = useState<ValidatorKeyErrorCode | null>(null);
  const problem = passwordProblem(password, repeat);
  const isReady = password !== "" && problem === null;

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setIsBusy(true);
    const result = await window.api.validatorKeys.moveOut({
      password,
      dialogText: { title: t("staking:moveOut.pickFolder"), filterName: "" },
    });
    setIsBusy(false);
    setError(result.ok ? null : result.code);
    setIsNotWritten(result.ok && !result.value);
    if (result.ok && result.value) onClose();
  };

  return (
    <SettingsDialog
      title={t("staking:moveOut.title")}
      actions={
        <>
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.secondary}
            disabled={isBusy}
            onClick={onClose}
          >
            {t("staking:keys.cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={isBusy || !isReady}
            className={`${DIALOG_BUTTON_CLASS.primary} disabled:opacity-50`}
          >
            {t("staking:moveOut.confirmAction")}
          </button>
        </>
      }
    >
      <Notice tone="warning" title={t("staking:moveOut.warnTitle")}>
        {t("staking:moveOut.warn")}
      </Notice>
      <form
        id={formId}
        onSubmit={(event) => void handleSubmit(event)}
        className="space-y-4"
      >
        <PasswordField
          label={t("staking:moveOut.passwordLabel")}
          value={password}
          onChange={setPassword}
        />
        <PasswordField
          label={t("staking:moveOut.repeatLabel")}
          value={repeat}
          onChange={setRepeat}
        />
        {problem !== null && (
          <p className="text-xs text-slate-500 dark:text-gray-400">
            {t(problem)}
          </p>
        )}
      </form>
      {isNotWritten && <p role="status">{t("staking:moveOut.notWritten")}</p>}
      <KeyError code={error} />
    </SettingsDialog>
  );
}
