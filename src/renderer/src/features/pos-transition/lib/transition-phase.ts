import type { PosSchedule } from "@bridge/pos-schedule";

const MINUTE_MS = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

/** Where the app stands relative to the PoS switch. */
export const TransitionPhase = {
  /** Before the notice start: nothing is shown. */
  HIDDEN: "hidden",
  /** Notice start until the switch: banners count down. */
  COUNTDOWN: "countdown",
  /** The switch is postponed: banners show, with no date or countdown. */
  TBA: "tba",
  /** The switch time has passed: banners point to the announcements. */
  DUE: "due",
} as const;
export type TransitionPhase =
  (typeof TransitionPhase)[keyof typeof TransitionPhase];

/** Time left until the switch, for the d/h/m countdown. */
export interface RemainingTime {
  days: number;
  hours: number;
  minutes: number;
}

/**
 * Picks the transition phase for a moment in time.
 * @param nowMs - The current time in epoch milliseconds.
 * @param schedule - The effective schedule from main.
 * @returns The phase the notice is in.
 */
export function getTransitionPhase(
  nowMs: number,
  schedule: PosSchedule,
): TransitionPhase {
  if (nowMs < schedule.noticeStartMs) return TransitionPhase.HIDDEN;
  if (schedule.switchAtMs === null) return TransitionPhase.TBA;
  if (nowMs < schedule.switchAtMs) return TransitionPhase.COUNTDOWN;
  return TransitionPhase.DUE;
}

/**
 * Splits the time left until the switch into days, hours and minutes.
 * A partial minute counts as a whole one, so the countdown reads 0 only
 * once the switch time has come.
 * @param nowMs - The current time in epoch milliseconds.
 * @param switchAtMs - The switch time in epoch milliseconds.
 * @returns The remaining days, hours and minutes, never negative.
 */
export function splitRemaining(
  nowMs: number,
  switchAtMs: number,
): RemainingTime {
  const totalMinutes = Math.max(0, Math.ceil((switchAtMs - nowMs) / MINUTE_MS));
  const totalHours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  return {
    days: Math.floor(totalHours / HOURS_PER_DAY),
    hours: totalHours % HOURS_PER_DAY,
    minutes: totalMinutes % MINUTES_PER_HOUR,
  };
}
