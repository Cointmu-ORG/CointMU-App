import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { ValidatorRunState } from "@bridge/validator-keys";
import { cn } from "@/shared/lib";
import { DotPill, type DotPillTone } from "@/shared/ui";
import { useValidatorRunState } from "../model/use-run-state";

const RUN_STATE_TONES: Record<ValidatorRunState, DotPillTone> = {
  [ValidatorRunState.NONE]: "neutral",
  [ValidatorRunState.WAITING_FOR_SYNC]: "info",
  [ValidatorRunState.DOPPELGANGER]: "info",
  [ValidatorRunState.ACTIVE]: "success",
  [ValidatorRunState.HELD]: "warning",
  [ValidatorRunState.BLOCKED]: "danger",
  [ValidatorRunState.MOVED_OUT]: "neutral",
  [ValidatorRunState.EXITED]: "neutral",
};

/**
 * The validator line of the node card: what the key does right now.
 * @param props.className - The surrounding card's classes.
 * @returns The row; nothing without a key.
 */
export function ValidatorRunStateRow({
  className,
}: {
  className?: string;
}): JSX.Element | null {
  const { t } = useTranslation(["staking"]);
  const state = useValidatorRunState();
  if (state === null) return null;
  return (
    <div
      className={cn("flex flex-wrap items-center gap-2", className)}
      aria-live="polite"
    >
      <span className="text-xs font-medium text-slate-400">
        {t("staking:runState.label")}
      </span>
      <DotPill
        tone={RUN_STATE_TONES[state]}
        size="sm"
        label={t(`staking:runState.${state}`)}
      />
    </div>
  );
}
