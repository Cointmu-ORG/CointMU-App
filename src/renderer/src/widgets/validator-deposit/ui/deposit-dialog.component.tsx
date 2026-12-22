import { useId, useState, type FormEvent, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { DEPOSIT_CMU, WithdrawalKind } from "@bridge/validator-deposit";
import type { DerivedAccount } from "@/entities/account";
import { SendConfirmModal, usePasswordRequired } from "@/features/wallet";
import { DIALOG_BUTTON_CLASS, SettingsDialog } from "@/shared/ui";
import { useDepositFlow } from "../model/deposit-flow.hook";
import { DepositWarnings, WithdrawalChoice } from "./deposit-terms.component";

interface DepositDialogProps {
  account: DerivedAccount;
  ejectionCmu: string;
  /** Must be stable: the dialog moves the focus when it changes. */
  onClose: () => void;
}

/**
 * The deposit: warnings and the typed amount, then the wallet's review with
 * the decoded fields. Main checks, confirms and sends it.
 * @param props - The paying account, the ejection balance and the close handler.
 * @returns The open step.
 */
export function DepositDialog({
  account,
  ejectionCmu,
  onClose,
}: DepositDialogProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const formId = useId();
  const isPasswordRequired = usePasswordRequired();
  const flow = useDepositFlow(account, isPasswordRequired, onClose);
  const [kind, setKind] = useState<WithdrawalKind>(WithdrawalKind.SWEEP);
  const [typedAmount, setTypedAmount] = useState("");
  const canContinue =
    typedAmount.trim() === String(DEPOSIT_CMU) && !flow.isPreparing;

  if (flow.summary !== null) {
    return (
      <SendConfirmModal
        summary={flow.summary}
        isPasswordRequired={isPasswordRequired}
        onBack={flow.back}
        onConfirm={flow.confirm}
      />
    );
  }

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    if (canContinue) void flow.prepare(kind);
  };

  return (
    <SettingsDialog
      title={t("staking:validatorDeposit.title")}
      onClose={onClose}
      actions={
        <>
          <button
            type="button"
            className={DIALOG_BUTTON_CLASS.secondary}
            onClick={onClose}
          >
            {t("staking:keys.cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={!canContinue}
            className={`${DIALOG_BUTTON_CLASS.primary} disabled:opacity-50`}
          >
            {flow.isPreparing
              ? t("staking:validatorDeposit.preparing")
              : t("staking:validatorDeposit.review")}
          </button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={handleSubmit}
        className="space-y-4 max-h-[60vh] overflow-y-auto pr-1"
      >
        <DepositWarnings ejectionCmu={ejectionCmu} />
        <WithdrawalChoice
          address={account.address}
          kind={kind}
          onChange={setKind}
        />
        <label className="block">
          <span className="block text-xs font-bold text-slate-600 dark:text-gray-300 mb-1.5">
            {t("staking:validatorDeposit.typeAmount", { amount: DEPOSIT_CMU })}
          </span>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            value={typedAmount}
            onChange={(event) => setTypedAmount(event.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-950 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </label>
      </form>
      {flow.error && (
        <p
          role="alert"
          className="text-sm font-medium text-red-600 dark:text-red-400"
        >
          {flow.error}
        </p>
      )}
    </SettingsDialog>
  );
}
