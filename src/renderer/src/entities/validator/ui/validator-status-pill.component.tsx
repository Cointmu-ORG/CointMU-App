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
};

/**
 * @param props - The validator's lifecycle state.
 * @returns Its status pill: Pending, Active, Exiting, Slashed, Ejected or Exited.
 */
export function ValidatorStatusPill({
  state,
}: {
  state: ValidatorState;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const labels: Record<ValidatorState, string> = {
    [ValidatorState.PENDING]: t("staking:validator.state.pending"),
    [ValidatorState.ACTIVE]: t("staking:validator.state.active"),
    [ValidatorState.EXITING]: t("staking:validator.state.exiting"),
    [ValidatorState.SLASHED]: t("staking:validator.state.slashed"),
    [ValidatorState.EJECTED]: t("staking:validator.state.ejected"),
    [ValidatorState.EXITED]: t("staking:validator.state.exited"),
  };
  return <DotPill tone={TONES[state]} label={labels[state]} size="sm" />;
}
