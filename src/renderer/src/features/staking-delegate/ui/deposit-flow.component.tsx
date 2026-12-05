import { useEffect, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import {
  formatBps,
  stakingPoolService,
  type Address,
  type PoolSummary,
} from "@/entities/staking-pool";
import {
  DIALOG_BUTTON_CLASS,
  Notice,
  SettingsDialog,
  TbaChip,
} from "@/shared/ui";
import { cmuInputValue, formatCmu, parseCmu } from "@/shared/lib";
import { readBalanceWei } from "../model/account-balance";
import { confirmAndWrite } from "../model/simulated-write";
import { AmountField } from "./amount-field.component";
import { ConfirmWriteDialog } from "./confirm-write-dialog.component";

interface DepositFlowProps {
  pool: Address;
  summary: PoolSummary;
  account: Address;
  onClose: () => void;
  /** After a simulated deposit: reload and show the position. */
  onDone: () => void;
}

type Step = "amount" | "confirm" | "done";

/**
 * Deposit 1 (amount), 2 (confirm with password) and 3 (sent) from Penpot.
 * Minimum deposit (D1) and activation time are not decided yet.
 * @param props - Pool, its summary, account and handlers.
 * @returns The current step's dialog.
 */
export function DepositFlow({
  pool,
  summary,
  account,
  onClose,
  onDone,
}: DepositFlowProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const [step, setStep] = useState<Step>("amount");
  const [text, setText] = useState("");
  const [balance, setBalance] = useState<bigint | null>(null);
  const amount = parseCmu(text);

  useEffect(() => {
    void readBalanceWei(account).then(setBalance, () => setBalance(null));
  }, [account]);

  const amountError = ((): string | null => {
    if (text === "") return null;
    if (amount === null || amount === 0n) return t("staking:amount.invalid");
    if (balance !== null && amount > balance)
      return t("staking:amount.tooMuch");
    return null;
  })();
  const canReview = amount !== null && amount > 0n && amountError === null;

  if (step === "confirm" && amount !== null) {
    return (
      <ConfirmWriteDialog
        title={t("staking:deposit.confirmTitle")}
        rows={[
          { label: t("staking:deposit.pool"), value: summary.name },
          {
            label: t("staking:deposit.amount"),
            value: `${formatCmu(amount)} CMU`,
          },
          {
            label: t("staking:terms.commission"),
            value: formatBps(summary.commissionBps),
          },
          { label: t("staking:deposit.activation"), value: <TbaChip /> },
        ]}
        confirmLabel={t("staking:deposit.confirm")}
        onBack={() => setStep("amount")}
        onConfirm={async (password) => {
          const outcome = await confirmAndWrite(password, () =>
            stakingPoolService.deposit({
              pool,
              account,
              password,
              assets: amount,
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
        title={t("staking:deposit.doneTitle")}
        onClose={onDone}
        actions={
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.primary}
            onClick={onDone}
          >
            {t("staking:deposit.viewPosition")}
          </button>
        }
      >
        <p>
          {t("staking:deposit.doneBody", {
            amount: formatCmu(amount),
            pool: summary.name,
          })}
        </p>
        <Notice tone="info" title={t("staking:mock.simulationTitle")}>
          {t("staking:mock.noTransaction")}
        </Notice>
      </SettingsDialog>
    );
  }

  return (
    <SettingsDialog
      title={t("staking:deposit.title", { pool: summary.name })}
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
        label={t("staking:deposit.amount")}
        value={text}
        onChange={setText}
        onMax={() => balance !== null && setText(cmuInputValue(balance))}
        hint={t("staking:amount.available", {
          amount: balance === null ? "--" : formatCmu(balance),
        })}
        error={amountError}
      />
      <p className="flex items-center gap-2">
        {t("staking:terms.minDeposit")} <TbaChip />
      </p>
    </SettingsDialog>
  );
}
