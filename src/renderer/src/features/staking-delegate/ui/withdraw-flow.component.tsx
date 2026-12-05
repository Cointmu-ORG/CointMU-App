import { useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import {
  stakingPoolService,
  type Address,
  type Position,
} from "@/entities/staking-pool";
import {
  DIALOG_BUTTON_CLASS,
  Notice,
  SettingsDialog,
  TbaChip,
} from "@/shared/ui";
import { cmuInputValue, formatCmu, parseCmu } from "@/shared/lib";
import { confirmAndWrite } from "../model/simulated-write";
import { AmountField } from "./amount-field.component";
import { ConfirmWriteDialog } from "./confirm-write-dialog.component";

interface WithdrawFlowProps {
  pool: Address;
  poolName: string;
  account: Address;
  position: Position;
  onClose: () => void;
  /** After a simulated request: reload and show the tickets. */
  onDone: () => void;
}

type Step = "amount" | "confirm" | "done";

/** Shares for an amount; the whole position when it is all of it, so no dust stays. */
async function sharesFor(
  pool: Address,
  amount: bigint,
  position: Position,
): Promise<bigint> {
  if (amount >= position.assets) return position.shares;
  const shares = await stakingPoolService.convertToShares(pool, amount);
  return shares > position.shares ? position.shares : shares;
}

/** The four stages a withdrawal goes through; exit and buffer times are D13. */
function WithdrawSteps(): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const steps = [
    { key: "request", label: t("staking:withdraw.stepRequest"), isTba: false },
    { key: "queue", label: t("staking:withdraw.stepQueue"), isTba: true },
    { key: "buffer", label: t("staking:withdraw.stepBuffer"), isTba: true },
    { key: "claim", label: t("staking:withdraw.stepClaim"), isTba: false },
  ];
  return (
    <ol className="space-y-2">
      {steps.map((step, i) => (
        <li key={step.key} className="flex items-center gap-3">
          <span className="w-5 h-5 shrink-0 rounded-full bg-slate-100 dark:bg-gray-800 text-[11px] font-bold flex items-center justify-center">
            {i + 1}
          </span>
          <span className="flex-1">{step.label}</span>
          {step.isTba && <TbaChip />}
        </li>
      ))}
    </ol>
  );
}

/**
 * Withdraw 1 (amount and exit queue), 2 (confirm with password) and 3
 * (pending in the exit queue) from Penpot. Rewards are already in the
 * position value, so there is nothing else to collect.
 * @param props - Pool, account, position and handlers.
 * @returns The current step's dialog.
 */
export function WithdrawFlow({
  pool,
  poolName,
  account,
  position,
  onClose,
  onDone,
}: WithdrawFlowProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const [step, setStep] = useState<Step>("amount");
  const [text, setText] = useState("");
  const amount = parseCmu(text);
  const amountError = ((): string | null => {
    if (text === "") return null;
    if (amount === null || amount === 0n) return t("staking:amount.invalid");
    if (amount > position.assets) return t("staking:amount.tooMuch");
    return null;
  })();
  const canReview = amount !== null && amount > 0n && amountError === null;
  const cannotCancel = (
    <Notice tone="warning" title={t("staking:withdraw.noCancelTitle")}>
      {t("staking:withdraw.noCancelBody")}
    </Notice>
  );

  if (step === "confirm" && amount !== null) {
    return (
      <ConfirmWriteDialog
        title={t("staking:withdraw.confirmTitle")}
        rows={[
          { label: t("staking:deposit.pool"), value: poolName },
          {
            label: t("staking:withdraw.amount"),
            value: `${formatCmu(amount)} CMU`,
          },
          { label: t("staking:withdraw.exitTime"), value: <TbaChip /> },
        ]}
        warning={cannotCancel}
        confirmLabel={t("staking:withdraw.confirm")}
        onBack={() => setStep("amount")}
        onConfirm={async (password) => {
          const shares = await sharesFor(pool, amount, position);
          const outcome = await confirmAndWrite(password, () =>
            stakingPoolService.requestWithdraw({
              pool,
              account,
              password,
              shares,
            }),
          );
          if (outcome.isOk) setStep("done");
          return outcome;
        }}
      />
    );
  }

  if (step === "done" && amount !== null) {
    return (
      <SettingsDialog
        title={t("staking:withdraw.doneTitle")}
        onClose={onDone}
        actions={
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.primary}
            onClick={onDone}
          >
            {t("staking:withdraw.viewRequests")}
          </button>
        }
      >
        <p>{t("staking:withdraw.doneBody", { amount: formatCmu(amount) })}</p>
        <Notice tone="info" title={t("staking:mock.simulationTitle")}>
          {t("staking:mock.noTransaction")}
        </Notice>
      </SettingsDialog>
    );
  }

  return (
    <SettingsDialog
      title={t("staking:withdraw.title")}
      onClose={onClose}
      actions={
        <>
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.secondary}
            onClick={onClose}
          >
            {t("staking:confirm.cancel")}
          </button>
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.primary}
            disabled={!canReview}
            onClick={() => setStep("confirm")}
          >
            {t("staking:confirm.review")}
          </button>
        </>
      }
    >
      <AmountField
        label={t("staking:withdraw.amount")}
        value={text}
        onChange={setText}
        onMax={() => setText(cmuInputValue(position.assets))}
        hint={t("staking:withdraw.available", {
          amount: formatCmu(position.assets),
        })}
        error={amountError}
      />
      <WithdrawSteps />
      {cannotCancel}
      <p className="text-xs">{t("staking:withdraw.rewardsIncluded")}</p>
    </SettingsDialog>
  );
}
