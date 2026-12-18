import { useEffect, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import type {
  CreateKeyDisplay,
  ValidatorKeyErrorCode,
} from "@bridge/validator-keys";
import { DIALOG_BUTTON_CLASS, Notice, SettingsDialog } from "@/shared/ui";
import { CheckWordsForm } from "./check-words-form.component";
import { ExportSlashing } from "./export-slashing.component";
import { KeyError } from "./key-error.component";

/** The words leave the state with the "words" step: they are shown once. */
type Step =
  | { readonly kind: "loading" }
  | { readonly kind: "failed"; readonly code: ValidatorKeyErrorCode }
  | { readonly kind: "words"; readonly display: CreateKeyDisplay }
  | { readonly kind: "check"; readonly positions: readonly number[] }
  | { readonly kind: "created" };

function WordsStep({
  display,
  onWritten,
  onCancel,
}: {
  display: CreateKeyDisplay;
  onWritten: () => void;
  onCancel: () => void;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  return (
    <SettingsDialog
      title={t("staking:keys.createTitle")}
      actions={
        <>
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.secondary}
            onClick={onCancel}
          >
            {t("staking:keys.cancel")}
          </button>
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.primary}
            onClick={onWritten}
          >
            {t("staking:keys.writtenDown")}
          </button>
        </>
      }
    >
      <p>{t("staking:keys.wordsBody")}</p>
      <ol
        aria-label={t("staking:keys.wordsLabel")}
        className="grid grid-cols-3 gap-x-4 gap-y-1.5 rounded-xl border border-slate-200 dark:border-gray-700 p-4 text-slate-800 dark:text-gray-100"
      >
        {display.words.map((word, i) => (
          // A mnemonic can repeat a word, so its place is its identity.
          <li key={`${i}-${word}`} className="flex gap-2">
            <span className="w-5 text-right tabular-nums text-slate-500 dark:text-gray-400">
              {i + 1}
            </span>
            <span className="font-mono">{word}</span>
          </li>
        ))}
      </ol>
    </SettingsDialog>
  );
}

function CreatedStep({ onClose }: { onClose: () => void }): JSX.Element {
  const { t } = useTranslation(["staking"]);
  return (
    <SettingsDialog
      title={t("staking:keys.createdTitle")}
      actions={
        <button
          type="button"
          className={DIALOG_BUTTON_CLASS.primary}
          onClick={onClose}
        >
          {t("staking:keys.done")}
        </button>
      }
    >
      <p>{t("staking:keys.rebuild")}</p>
      <Notice tone="warning" title={t("staking:keys.onePlace")} />
      <ExportSlashing />
    </SettingsDialog>
  );
}

/**
 * Creates the validator key: 24 words shown once, a 3-word check, then the
 * backup advice. Closing it early drops the mnemonic in main.
 * @param props - The close handler.
 * @returns The dialog of the current step.
 */
export function CreateKeyDialog({
  onClose,
}: {
  onClose: () => void;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const [step, setStep] = useState<Step>({ kind: "loading" });

  useEffect(() => {
    let isOpen = true;
    const { beginCreate, cancelCreate } = window.api.validatorKeys;
    void beginCreate().then((result) => {
      if (!isOpen) return;
      setStep(
        result.ok
          ? { kind: "words", display: result.value }
          : { kind: "failed", code: result.code },
      );
    });
    return () => {
      isOpen = false;
      void cancelCreate();
    };
  }, []);

  if (step.kind === "words") {
    const positions = step.display.checkPositions;
    return (
      <WordsStep
        display={step.display}
        onWritten={() => setStep({ kind: "check", positions })}
        onCancel={onClose}
      />
    );
  }
  if (step.kind === "check") {
    return (
      <CheckWordsForm
        positions={step.positions}
        onCreated={() => setStep({ kind: "created" })}
        onCancel={onClose}
      />
    );
  }
  if (step.kind === "created") return <CreatedStep onClose={onClose} />;
  return (
    <SettingsDialog
      title={t("staking:keys.createTitle")}
      actions={
        <button
          type="button"
          className={DIALOG_BUTTON_CLASS.secondary}
          onClick={onClose}
        >
          {t("staking:keys.cancel")}
        </button>
      }
    >
      {step.kind === "loading" ? (
        <p role="status">{t("staking:keys.loading")}</p>
      ) : (
        <KeyError code={step.code} />
      )}
    </SettingsDialog>
  );
}
