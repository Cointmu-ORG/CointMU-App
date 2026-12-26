import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { DEPOSIT_CMU, WithdrawalKind } from "@bridge/validator-deposit";
import { ValidatorBetaNotice } from "@/features/validator-keys";
import { Notice } from "@/shared/ui";

const WARNINGS = ["irreversible", "locked", "online", "slashing"] as const;

/**
 * What the user takes on with a deposit (design 3.2).
 * @param props.ejectionCmu - The balance at which the network removes a
 *   validator.
 * @returns The warnings.
 */
export function DepositWarnings({
  ejectionCmu,
}: {
  ejectionCmu: string;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  return (
    <>
      <ValidatorBetaNotice />
      <Notice tone="danger" title={t("staking:validatorDeposit.warnTitle")}>
        <ul className="list-disc pl-4 space-y-1">
          {WARNINGS.map((id) => (
            <li key={id}>
              {t(`staking:validatorDeposit.warn.${id}`, {
                amount: DEPOSIT_CMU,
              })}
            </li>
          ))}
        </ul>
      </Notice>
      <Notice tone="warning" title={t("staking:validatorDeposit.offlineTitle")}>
        {t("staking:validatorDeposit.offlineBody", { ejection: ejectionCmu })}
      </Notice>
    </>
  );
}

interface WithdrawalChoiceProps {
  address: string;
  kind: WithdrawalKind;
  onChange: (kind: WithdrawalKind) => void;
}

/**
 * Where the withdrawals go, and the 0x02 choice behind "Advanced" (N6).
 * @param props - The wallet address and the chosen kind.
 * @returns The block.
 */
export function WithdrawalChoice({
  address,
  kind,
  onChange,
}: WithdrawalChoiceProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  return (
    <div className="space-y-2">
      <p>{t("staking:validatorDeposit.withdrawalTo")}</p>
      <p className="font-mono text-xs break-all text-slate-700 dark:text-gray-300">
        {address}
      </p>
      <p>{t("staking:validatorDeposit.sweep", { amount: DEPOSIT_CMU })}</p>
      <details>
        <summary className="cursor-pointer font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded">
          {t("staking:validatorDeposit.advanced")}
        </summary>
        <div className="pt-2 space-y-2">
          <p>{t("staking:validatorDeposit.compoundingBody")}</p>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1 accent-accent"
              checked={kind === WithdrawalKind.COMPOUNDING}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? WithdrawalKind.COMPOUNDING
                    : WithdrawalKind.SWEEP,
                )
              }
            />
            <span>{t("staking:validatorDeposit.compoundingUse")}</span>
          </label>
        </div>
      </details>
    </div>
  );
}
