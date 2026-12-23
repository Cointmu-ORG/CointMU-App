import { useCallback, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import type { ValidatorKeyInfo } from "@bridge/validator-keys";
import {
  exitTimesOf,
  type ExitTimes,
  type StakingSnapshot,
  ValidatorState,
} from "@/entities/validator";
import { formatDateTime } from "@/shared/lib";
import { Button, Notice } from "@/shared/ui";
import { ExitDialog } from "./exit-dialog.component";

/** The exit with this install's key: main asks once more, signs and sends. */
function KeyExitDialog({
  index,
  times,
  onSent,
  onClose,
}: {
  index: string;
  times: ExitTimes;
  onSent: () => void;
  onClose: () => void;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (typed: string): Promise<void> => {
    setIsBusy(true);
    setError("");
    const result = await window.api.validatorExit.submit(typed);
    setIsBusy(false);
    if (result.ok) onSent();
    else setError(t(`staking:keys.error.${result.code}`));
  };

  return (
    <ExitDialog
      index={index}
      earliestPayoutMs={times.earliestPayoutMs}
      submitLabel={t("staking:exit.action")}
      isBusy={isBusy}
      error={error}
      onSubmit={(typed) => void submit(typed)}
      onClose={onClose}
    />
  );
}

interface KeyExitProps {
  info: ValidatorKeyInfo;
  staking: StakingSnapshot;
  /** The exit was sent; read the key again. */
  onChanged: () => void;
}

/**
 * The voluntary exit of this install's validator: from when it is possible,
 * the button, or how far a sent exit is.
 * @param props - The key, the chain's view and the change handler.
 * @returns The block; nothing before the validator is active or once it left.
 */
export function KeyExit({
  info,
  staking,
  onChanged,
}: KeyExitProps): JSX.Element | null {
  const { t, i18n } = useTranslation(["staking"]);
  const [isOpen, setIsOpen] = useState(false);
  const close = useCallback(() => setIsOpen(false), []);
  const validator = staking.validators.find(
    ({ view }) => view.pubkey === info.pubkey,
  );
  if (validator === undefined) return null;

  const { state, index } = validator.view;
  const times = exitTimesOf(validator, staking.network, staking.readAt);
  const dateOf = (atMs: number | null): string =>
    atMs === null ? "--" : formatDateTime(atMs, i18n.language);

  if (state === ValidatorState.EXITING) {
    return (
      <Notice tone="warning" title={t("staking:exit.exitingTitle")}>
        {t("staking:exit.exitingBody", {
          exit: dateOf(times.exitMs),
          payout: dateOf(times.withdrawableMs),
        })}
      </Notice>
    );
  }
  if (state !== ValidatorState.ACTIVE) return null;
  if (!times.canExit) {
    return (
      <p className="text-xs text-slate-500 dark:text-gray-400">
        {t("staking:exit.tooEarly", { time: dateOf(times.earliestExitMs) })}
      </p>
    );
  }
  const isSent = info.exitSentAtMs !== null;
  return (
    <div className="space-y-2">
      {isSent && (
        <Notice tone="info" title={t("staking:exit.sentTitle")}>
          {t("staking:exit.sentBody", { time: dateOf(info.exitSentAtMs) })}
        </Notice>
      )}
      <Button variant="secondary" size="sm" onClick={() => setIsOpen(true)}>
        {t(isSent ? "staking:exit.again" : "staking:exit.action")}
      </Button>
      <p className="text-xs text-slate-500 dark:text-gray-400">
        {t("staking:exit.hint")}
      </p>
      {isOpen && (
        <KeyExitDialog
          index={index}
          times={times}
          onClose={close}
          onSent={() => {
            close();
            onChanged();
          }}
        />
      )}
    </div>
  );
}
