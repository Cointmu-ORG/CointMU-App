import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { DotPill, type DotPillTone } from "@/shared/ui";
import { ValidatorState } from "../model/validator-status";

const TONES: Record<ValidatorState, DotPillTone> = {
  [ValidatorState.PENDING]: "info",
  [ValidatorState.ACTIVE]: "success",
  [ValidatorState.EXITING]: "warning",
  [ValidatorState.SLASHED]: "danger",
  [ValidatorState.EJECTED]: "neutral",
  [ValidatorState.EXITED]: "neutral",
  [ValidatorState.WITHDRAWABLE]: "info",
  [ValidatorState.WITHDRAWN]: "neutral",
};

interface ValidatorStatusPillProps {
  state: ValidatorState;
  /** From isValidatorOffline; only active and exiting validators show it. */
  isOffline?: boolean;
}

/**
 * @param props - The validator's lifecycle state and whether it is offline.
 * @returns Its status pill: Pending, Active, Active · Offline, Exiting,
 *   Exiting · Offline, Slashed, Ejected, Exited, Withdrawable or Withdrawn.
 */
export function ValidatorStatusPill({
  state,
  isOffline = false,
}: ValidatorStatusPillProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const labels: Record<ValidatorState, string> = {
    [ValidatorState.PENDING]: t("staking:validator.state.pending"),
    [ValidatorState.ACTIVE]: t("staking:validator.state.active"),
    [ValidatorState.EXITING]: t("staking:validator.state.exiting"),
    [ValidatorState.SLASHED]: t("staking:validator.state.slashed"),
    [ValidatorState.EJECTED]: t("staking:validator.state.ejected"),
    [ValidatorState.EXITED]: t("staking:validator.state.exited"),
    [ValidatorState.WITHDRAWABLE]: t("staking:validator.state.withdrawable"),
    [ValidatorState.WITHDRAWN]: t("staking:validator.state.withdrawn"),
  };
  if (isOffline && state === ValidatorState.ACTIVE) {
    return (
      <DotPill
        tone="warning"
        label={t("staking:validator.state.activeOffline")}
        size="sm"
      />
    );
  }
  if (isOffline && state === ValidatorState.EXITING) {
    return (
      <DotPill
        tone="warning"
        label={t("staking:validator.state.exitingOffline")}
        size="sm"
      />
    );
  }
  return <DotPill tone={TONES[state]} label={labels[state]} size="sm" />;
}
