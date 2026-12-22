import { useCallback, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { DEPOSIT_CMU, DepositState } from "@bridge/validator-deposit";
import type { DerivedAccount } from "@/entities/account";
import { KeyError } from "@/features/validator-keys";
import { Button, Notice } from "@/shared/ui";
import { useDepositState } from "../model/deposit-state.hook";
import { DepositDialog } from "./deposit-dialog.component";

interface ValidatorDepositProps {
  /** The active account; undefined before a wallet exists. */
  account: DerivedAccount | undefined;
  ejectionCmu: string;
}

/**
 * The deposit of this install's running key: the button, or what became of
 * the deposit that was sent.
 * @param props - The paying account and the ejection balance.
 * @returns The block; nothing while main answers.
 */
export function ValidatorDeposit({
  account,
  ejectionCmu,
}: ValidatorDepositProps): JSX.Element | null {
  const { t } = useTranslation(["staking"]);
  const { result, reload } = useDepositState();
  const [isOpen, setIsOpen] = useState(false);
  const close = useCallback(() => {
    setIsOpen(false);
    reload();
  }, [reload]);

  if (result === null) return null;
  if (!result.ok) return <KeyError code={result.code} />;
  if (result.value !== DepositState.NOT_SENT) {
    const isIncluded = result.value === DepositState.INCLUDED;
    return (
      <Notice
        tone={isIncluded ? "success" : "info"}
        title={t(`staking:validatorDeposit.state.${result.value}.title`)}
      >
        {t(`staking:validatorDeposit.state.${result.value}.body`)}
      </Notice>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-gray-400">
        {t(
          account
            ? "staking:validatorDeposit.intro"
            : "staking:validatorDeposit.noAccount",
          { amount: DEPOSIT_CMU },
        )}
      </p>
      <Button disabled={!account} onClick={() => setIsOpen(true)}>
        {t("staking:validatorDeposit.action", { amount: DEPOSIT_CMU })}
      </Button>
      {isOpen && account && (
        <DepositDialog
          account={account}
          ejectionCmu={ejectionCmu}
          onClose={close}
        />
      )}
    </div>
  );
}
