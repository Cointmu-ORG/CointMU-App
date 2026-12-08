import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import {
  CredentialType,
  ValidatorState,
  isValidatorOffline,
  offlineCostGwei,
  type ValidatorSnapshot,
} from "@/entities/validator";
import { Button, Notice } from "@/shared/ui";
import { formatGweiAsCmu } from "@/shared/lib";

interface ValidatorWarningsProps {
  snapshot: ValidatorSnapshot;
  ejectionBalanceGwei: string;
  /** null until pools exist: the low-balance notice offers no switch. */
  onSwitchToDelegation: (() => void) | null;
}

/**
 * Offline impact, low balance, slashed/ejected and credential notices.
 * @param props - The snapshot, the ejection limit and the switch handler.
 * @returns The notices that apply, or nothing.
 */
export function ValidatorWarnings({
  snapshot,
  ejectionBalanceGwei,
  onSwitchToDelegation,
}: ValidatorWarningsProps): JSX.Element | null {
  const { t } = useTranslation(["staking"]);
  const { view, performance } = snapshot;
  const notices: JSX.Element[] = [];
  if (view.state === ValidatorState.SLASHED) {
    notices.push(
      <Notice
        key="slashed"
        tone="danger"
        title={t("staking:validator.slashedTitle")}
      >
        {t("staking:validator.slashedBody")}
      </Notice>,
    );
  }
  if (view.state === ValidatorState.EJECTED) {
    notices.push(
      <Notice
        key="ejected"
        tone="info"
        title={t("staking:validator.ejectedTitle")}
      >
        {t("staking:validator.ejectedBody")}
      </Notice>,
    );
  }
  if (isValidatorOffline(view, performance)) {
    notices.push(
      <Notice
        key="offline"
        tone="warning"
        title={t("staking:validator.offlineTitle")}
      >
        {t("staking:validator.offlineBody", {
          missed: performance.missedCount,
          total: performance.epochs.length,
          amount: formatGweiAsCmu(offlineCostGwei(performance)),
        })}
      </Notice>,
    );
  }
  if (view.isLowBalance) {
    notices.push(
      <Notice key="low" tone="warning" title={t("staking:validator.lowTitle")}>
        <p>
          {t(
            onSwitchToDelegation === null
              ? "staking:validator.lowBodyNoPools"
              : "staking:validator.lowBody",
            { limit: formatGweiAsCmu(BigInt(ejectionBalanceGwei)) },
          )}
        </p>
        {onSwitchToDelegation !== null && (
          <Button
            size="sm"
            variant="secondary"
            className="mt-2"
            onClick={onSwitchToDelegation}
          >
            {t("staking:validator.switch")}
          </Button>
        )}
      </Notice>,
    );
  }
  if (view.credentialType === CredentialType.BLS) {
    notices.push(
      <Notice key="bls" tone="info" title={t("staking:validator.blsTitle")}>
        {t("staking:validator.blsBody")}
      </Notice>,
    );
  }
  if (view.credentialType === CredentialType.COMPOUNDING) {
    notices.push(
      <Notice
        key="0x02"
        tone="info"
        title={t("staking:validator.compoundingTitle")}
      >
        {t("staking:validator.compoundingBody")}
      </Notice>,
    );
  }
  return notices.length > 0 ? <div className="space-y-3">{notices}</div> : null;
}
