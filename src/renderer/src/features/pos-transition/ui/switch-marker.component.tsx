import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { Clock } from "lucide-react";
import { useTransitionClock } from "../lib/transition-clock.hook";
import { useSwitchDateLabel } from "../lib/switch-date.hook";
import { TransitionPhase } from "../lib/transition-phase";

const MARKER_ICON_PX = 14;

/**
 * Icon-only clock on the Mining sidebar item while the switch approaches.
 * @returns The marker, or null before the notice starts.
 */
export function MiningSwitchMarker(): JSX.Element | null {
  const { t } = useTranslation(["mining"]);
  const { phase, switchAtMs } = useTransitionClock();
  const switchDate = useSwitchDateLabel(switchAtMs);
  if (phase === TransitionPhase.HIDDEN) return null;

  const label =
    switchDate === null
      ? t("posTransition.tbaMarker")
      : t("posTransition.marker", { date: switchDate });
  return (
    <span role="img" title={label} aria-label={label}>
      <Clock
        width={MARKER_ICON_PX}
        height={MARKER_ICON_PX}
        aria-hidden="true"
      />
    </span>
  );
}
