import { useEffect, useId, useState, type FormEvent, type JSX } from "react";
import { useTranslation } from "react-i18next";
import type { ValidatorKeyErrorCode } from "@bridge/validator-keys";
import {
  Button,
  DIALOG_BUTTON_CLASS,
  Notice,
  SettingsDialog,
} from "@/shared/ui";
import { FIELD_CLASS, LABEL_CLASS } from "./field.constants";
import { KeyError } from "./key-error.component";

interface ImportKeyDialogProps {
  /** How long 2 epochs last on this network. */
  noSigningMinutes: number;
  onClose: () => void;
}

/**
 * Imports an EIP-2335 keystore with its EIP-3076 file. The files stay in
 * main: the renderer learns the key's public key and that a file was picked.
 * @param props - The 2-epoch time and the close handler.
 * @returns The dialog.
 */
export function ImportKeyDialog({
  noSigningMinutes,
  onClose,
}: ImportKeyDialogProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const formId = useId();
  const [pubkey, setPubkey] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [hasSlashingFile, setHasSlashingFile] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<ValidatorKeyErrorCode | null>(null);
  const isReady =
    pubkey !== null && password !== "" && (hasSlashingFile || isConfirmed);

  useEffect(() => () => void window.api.validatorKeys.cancelImport(), []);

  const pickKeystore = async (): Promise<void> => {
    const result = await window.api.validatorKeys.pickKeystore({
      title: t("staking:keys.pickKeystore"),
      filterName: "JSON",
    });
    setError(result.ok ? null : result.code);
    if (result.ok && result.value !== null) setPubkey(result.value);
  };
  const pickSlashing = async (): Promise<void> => {
    const result = await window.api.validatorKeys.pickSlashingFile({
      title: t("staking:keys.pickSlashing"),
      filterName: "JSON",
    });
    setError(result.ok ? null : result.code);
    if (result.ok && result.value) setHasSlashingFile(true);
  };
  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setIsBusy(true);
    const result = await window.api.validatorKeys.importKey({
      password,
      isWithoutSlashingFile: !hasSlashingFile,
    });
    setIsBusy(false);
    if (result.ok) onClose();
    else setError(result.code);
  };

  return (
    <SettingsDialog
      title={t("staking:keys.importTitle")}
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
            {t("staking:keys.importAction")}
          </button>
        </>
      }
    >
      <Notice tone="warning" title={t("staking:keys.stopFirst")} />
      <form
        id={formId}
        onSubmit={(event) => void handleSubmit(event)}
        className="space-y-4"
      >
        <div className="space-y-1.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void pickKeystore()}
          >
            {t("staking:keys.pickKeystore")}
          </Button>
          {pubkey !== null && (
            <p className="font-mono text-xs break-all">{pubkey}</p>
          )}
        </div>
        <label className="block">
          <span className={LABEL_CLASS}>{t("staking:keys.passwordLabel")}</span>
          <input
            type="password"
            autoComplete="off"
            maxLength={1024}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={FIELD_CLASS}
          />
        </label>
        <div className="space-y-1.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void pickSlashing()}
          >
            {t("staking:keys.pickSlashing")}
          </Button>
          {hasSlashingFile ? (
            <p role="status">{t("staking:keys.slashingPicked")}</p>
          ) : (
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={isConfirmed}
                onChange={(event) => setIsConfirmed(event.target.checked)}
                className="mt-1"
              />
              <span>
                {t("staking:keys.noSlashingFile", {
                  minutes: noSigningMinutes,
                })}
              </span>
            </label>
          )}
        </div>
      </form>
      <KeyError code={error} />
    </SettingsDialog>
  );
}
