import { useEffect, useState } from "react";
import { TRANSITION_TICK_INTERVAL_MS } from "../config/pos-transition.constants";
import { usePosSchedule } from "./pos-schedule.hook";
import {
  getTransitionPhase,
  splitRemaining,
  type RemainingTime,
  type TransitionPhase,
} from "./transition-phase";

interface TransitionClock {
  phase: TransitionPhase;
  /** Time left; zero when the switch is postponed. */
  remaining: RemainingTime;
  /** The switch time, or null while it is to be announced. */
  switchAtMs: number | null;
}

const NO_TIME_LEFT: RemainingTime = { days: 0, hours: 0, minutes: 0 };

/**
 * The transition phase and time left for main's schedule, refreshed once a
 * minute.
 * @returns The current phase, the d/h/m left and the switch time.
 */
export function useTransitionClock(): TransitionClock {
  const schedule = usePosSchedule();
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(
      () => setNowMs(Date.now()),
      TRANSITION_TICK_INTERVAL_MS,
    );
    return () => clearInterval(timer);
  }, []);
  const { switchAtMs } = schedule;
  return {
    phase: getTransitionPhase(nowMs, schedule),
    remaining:
      switchAtMs === null ? NO_TIME_LEFT : splitRemaining(nowMs, switchAtMs),
    switchAtMs,
  };
}
