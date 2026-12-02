import { useEffect, useState } from "react";
import { TRANSITION_TICK_INTERVAL_MS } from "../config/pos-transition.constants";
import {
  getTransitionPhase,
  splitRemaining,
  type RemainingTime,
  type TransitionPhase,
} from "./transition-phase";

interface TransitionClock {
  phase: TransitionPhase;
  remaining: RemainingTime;
}

/**
 * The transition phase and time left, refreshed once a minute.
 * @returns The current phase and the d/h/m left until the switch.
 */
export function useTransitionClock(): TransitionClock {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(
      () => setNowMs(Date.now()),
      TRANSITION_TICK_INTERVAL_MS,
    );
    return () => clearInterval(timer);
  }, []);
  return {
    phase: getTransitionPhase(nowMs),
    remaining: splitRemaining(nowMs),
  };
}
