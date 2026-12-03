import { describe, expect, it } from "vitest";
import {
  DEFAULT_POS_SCHEDULE,
  NOTICE_START_MS,
  SWITCH_AT_MS,
  type PosSchedule,
} from "@bridge/pos-schedule";
import {
  TransitionPhase,
  getTransitionPhase,
  splitRemaining,
} from "./transition-phase";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const POSTPONED: PosSchedule = {
  noticeStartMs: NOTICE_START_MS,
  switchAtMs: null,
};

describe("default schedule", () => {
  it("starts on 2026-12-05 00:00 WIB and switches 50 days later", () => {
    expect(new Date(NOTICE_START_MS).toISOString()).toBe(
      "2026-12-04T17:00:00.000Z",
    );
    expect(SWITCH_AT_MS - NOTICE_START_MS).toBe(50 * DAY_MS);
  });
});

describe("getTransitionPhase", () => {
  const phaseAt = (nowMs: number, schedule = DEFAULT_POS_SCHEDULE) =>
    getTransitionPhase(nowMs, schedule);

  it("hides the notice before the start", () => {
    expect(phaseAt(NOTICE_START_MS - 1)).toBe(TransitionPhase.HIDDEN);
  });

  it("counts down from the start until just before the switch", () => {
    expect(phaseAt(NOTICE_START_MS)).toBe(TransitionPhase.COUNTDOWN);
    expect(phaseAt(SWITCH_AT_MS - 1)).toBe(TransitionPhase.COUNTDOWN);
  });

  it("is due from the switch time on", () => {
    expect(phaseAt(SWITCH_AT_MS)).toBe(TransitionPhase.DUE);
    expect(phaseAt(SWITCH_AT_MS + DAY_MS)).toBe(TransitionPhase.DUE);
  });

  it("follows an overridden switch time", () => {
    const later = {
      ...DEFAULT_POS_SCHEDULE,
      switchAtMs: SWITCH_AT_MS + DAY_MS,
    };

    expect(phaseAt(SWITCH_AT_MS, later)).toBe(TransitionPhase.COUNTDOWN);
  });

  it("is to be announced, never due, while the switch is postponed", () => {
    expect(phaseAt(NOTICE_START_MS - 1, POSTPONED)).toBe(
      TransitionPhase.HIDDEN,
    );
    expect(phaseAt(NOTICE_START_MS, POSTPONED)).toBe(TransitionPhase.TBA);
    expect(phaseAt(SWITCH_AT_MS + 365 * DAY_MS, POSTPONED)).toBe(
      TransitionPhase.TBA,
    );
  });
});

describe("splitRemaining", () => {
  it("splits the time left into days, hours and minutes", () => {
    const now = SWITCH_AT_MS - (3 * DAY_MS + 14 * HOUR_MS + 22 * MINUTE_MS);

    expect(splitRemaining(now, SWITCH_AT_MS)).toEqual({
      days: 3,
      hours: 14,
      minutes: 22,
    });
  });

  it("rounds a partial minute up so the last minute never reads 0", () => {
    expect(splitRemaining(SWITCH_AT_MS - 1, SWITCH_AT_MS)).toEqual({
      days: 0,
      hours: 0,
      minutes: 1,
    });
  });

  it("shows the full 50 days at the start", () => {
    expect(splitRemaining(NOTICE_START_MS, SWITCH_AT_MS)).toEqual({
      days: 50,
      hours: 0,
      minutes: 0,
    });
  });

  it("never goes negative after the switch", () => {
    expect(splitRemaining(SWITCH_AT_MS + HOUR_MS, SWITCH_AT_MS)).toEqual({
      days: 0,
      hours: 0,
      minutes: 0,
    });
  });
});
