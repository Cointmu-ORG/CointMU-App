import { useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { Clock } from "lucide-react";
import { useTransitionClock } from "../lib/transition-clock.hook";
import { useSwitchDateLabel } from "../lib/switch-date.hook";
import { TransitionPhase, type RemainingTime } from "../lib/transition-phase";
import { SwitchExplainer } from "./switch-explainer.component";

const PAD_LENGTH = 2;
const CLOCK_ICON_PX = 18;
const MARKER_ICON_PX = 14;
const COUNTDOWN_TONE =
  "border-accent/20 bg-accent/5 text-slate-800 dark:bg-accent/10 dark:text-gray-100";
const DUE_TONE =
  "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-100";
const LINK =
  "font-semibold text-accent underline-offset-2 hover:underline rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const pad = (value: number): string => String(value).padStart(PAD_LENGTH, "0");

/** Countdown values for the i18n string: days as is, hours and minutes padded. */
const countdownValues = (remaining: RemainingTime): Record<string, string> => ({
  days: String(remaining.days),
  hours: pad(remaining.hours),
  minutes: pad(remaining.minutes),
});

/**
 * Full PoW to PoS notice for the Mining page: what happens, a d/h/m
 * countdown to the switch, and the "What changes" explainer. Once the
 * switch time passes it asks for the staking update; mining keeps running.
 * @returns The banner, or null before the notice starts.
 */
export function MiningSwitchBanner(): JSX.Element | null {
  const { t } = useTranslation(["mining"]);
  const { phase, remaining } = useTransitionClock();
  const switchDate = useSwitchDateLabel();
  const [isExplainerOpen, setIsExplainerOpen] = useState(false);
  if (phase === TransitionPhase.HIDDEN) return null;

  const isDue = phase === TransitionPhase.DUE;
  return (
    <section
      role="status"
      className={`flex items-center gap-6 rounded-2xl border p-5 ${isDue ? DUE_TONE : COUNTDOWN_TONE}`}
    >
      <div className="flex-1 min-w-0 space-y-1">
        <p className="font-bold">
          {isDue
            ? t("posTransition.dueTitle")
            : t("posTransition.title", { date: switchDate })}
        </p>
        <p className="text-sm opacity-90">
          {isDue ? t("posTransition.dueBody") : t("posTransition.body")}
        </p>
        <button
          type="button"
          onClick={() => setIsExplainerOpen(true)}
          className={`text-sm ${LINK}`}
        >
          {t("posTransition.whatChanges")}
        </button>
      </div>
      {!isDue && (
        <div className="shrink-0 text-right">
          <p className="text-[10px] font-semibold tracking-[0.15em] uppercase opacity-70">
            {t("posTransition.timeLeft")}
          </p>
          <p className="text-2xl font-bold tabular-nums">
            {t("posTransition.countdown", countdownValues(remaining))}
          </p>
        </div>
      )}
      {isExplainerOpen && (
        <SwitchExplainer onClose={() => setIsExplainerOpen(false)} />
      )}
    </section>
  );
}

/**
 * One-line PoW to PoS notice for the Dashboard, with a compact countdown.
 * @returns The bar, or null before the notice starts.
 */
export function MiningSwitchBar(): JSX.Element | null {
  const { t } = useTranslation(["mining"]);
  const { phase, remaining } = useTransitionClock();
  const switchDate = useSwitchDateLabel();
  const [isExplainerOpen, setIsExplainerOpen] = useState(false);
  if (phase === TransitionPhase.HIDDEN) return null;

  const isDue = phase === TransitionPhase.DUE;
  return (
    <div
      role="status"
      className={`flex items-center gap-3 rounded-xl border px-4 py-2.5 text-sm ${isDue ? DUE_TONE : COUNTDOWN_TONE}`}
    >
      <Clock
        className="shrink-0"
        width={CLOCK_ICON_PX}
        height={CLOCK_ICON_PX}
        aria-hidden="true"
      />
      <p className="flex-1 min-w-0 truncate">
        {isDue
          ? t("posTransition.dueTitle")
          : t("posTransition.compact", { date: switchDate })}
      </p>
      {!isDue && (
        <span className="shrink-0 font-semibold tabular-nums">
          {t("posTransition.countdown", countdownValues(remaining))}
        </span>
      )}
      <button
        type="button"
        onClick={() => setIsExplainerOpen(true)}
        className={`shrink-0 ${LINK}`}
      >
        {t("posTransition.learnMore")}
      </button>
      {isExplainerOpen && (
        <SwitchExplainer onClose={() => setIsExplainerOpen(false)} />
      )}
    </div>
  );
}

/**
 * Icon-only clock on the Mining sidebar item while the switch approaches.
 * @returns The marker, or null before the notice starts.
 */
export function MiningSwitchMarker(): JSX.Element | null {
  const { t } = useTranslation(["mining"]);
  const { phase } = useTransitionClock();
  const switchDate = useSwitchDateLabel();
  if (phase === TransitionPhase.HIDDEN) return null;

  const label = t("posTransition.marker", { date: switchDate });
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
