import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  daysBefore,
  formatAge,
  formatDateTime,
  formatElapsed,
  isWithinLastDay,
  localClockTime,
  localDayKey,
} from "./time.util";

const NOW_SECONDS = 1_800_000_000;
const MINUTE_SECONDS = 60;
const HOUR_SECONDS = 60 * MINUTE_SECONDS;

describe("formatAge", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW_SECONDS * 1000);
  });
  afterEach(() => vi.useRealTimers());

  it("uses the largest whole unit reached", () => {
    expect(formatAge(NOW_SECONDS - 5, "en")).toBe("5 seconds ago");
    expect(formatAge(NOW_SECONDS - 3 * MINUTE_SECONDS - 59, "en")).toBe(
      "3 minutes ago",
    );
    expect(formatAge(NOW_SECONDS - 2 * HOUR_SECONDS, "en")).toBe("2 hours ago");
  });

  it("follows each language's plural rules", () => {
    expect(formatAge(NOW_SECONDS - 1, "en")).toBe("1 second ago");
    expect(formatAge(NOW_SECONDS - 2 * MINUTE_SECONDS, "ru")).toBe(
      "2 минуты назад",
    );
    expect(formatAge(NOW_SECONDS - 5 * MINUTE_SECONDS, "ru")).toBe(
      "5 минут назад",
    );
  });

  it("clamps a timestamp from the future to now", () => {
    expect(formatAge(NOW_SECONDS + 30, "en")).toBe("now");
  });

  it("returns the placeholder for a missing timestamp", () => {
    expect(formatAge(0, "en")).toBe("--");
    expect(formatAge(Number.NaN, "en")).toBe("--");
  });
});

describe("formatDateTime", () => {
  it("formats the date and time in the given language", () => {
    const timestampMs = Date.UTC(2026, 9, 24, 12, 0);

    expect(formatDateTime(timestampMs, "en")).toContain("2026");
    expect(formatDateTime(timestampMs, "en")).not.toBe(
      formatDateTime(timestampMs, "ja"),
    );
  });
});

// UTC+7 and UTC-8: a UTC day key is wrong just after midnight in the first
// and just before midnight in the second, which CI's own UTC zone would hide.
describe.each(["Asia/Jakarta", "America/Los_Angeles"])(
  "local days in %s",
  (timeZone) => {
    beforeEach(() => vi.stubEnv("TZ", timeZone));
    afterEach(() => vi.unstubAllEnvs());

    it("keys a date near midnight by its local day", () => {
      expect(localDayKey(new Date(2026, 10, 29, 23, 59, 59))).toBe(
        "2026-11-29",
      );
      expect(localDayKey(new Date(2026, 10, 30, 0, 0, 1))).toBe("2026-11-30");
    });

    it("steps back across a month and a year", () => {
      expect(localDayKey(daysBefore(new Date(2026, 0, 1, 0, 30), 1))).toBe(
        "2025-12-31",
      );
    });
  },
);

describe("daysBefore", () => {
  beforeEach(() => vi.stubEnv("TZ", "America/New_York"));
  afterEach(() => vi.unstubAllEnvs());

  it("keeps the time of day across a DST change", () => {
    // DST starts on 8 March 2026 at 02:00, so that day has 23 hours.
    const earlier = daysBefore(new Date(2026, 2, 9, 0, 30), 1);

    expect(localDayKey(earlier)).toBe("2026-03-08");
    expect(earlier.getHours()).toBe(0);
  });

  it("does not change the date it is given", () => {
    const date = new Date(2026, 10, 29);

    daysBefore(date, 3);

    expect(localDayKey(date)).toBe("2026-11-29");
  });
});

describe("localClockTime", () => {
  it("pads a 24-hour local time", () => {
    expect(localClockTime(new Date(2026, 0, 1, 9, 5, 7))).toBe("09:05:07");
    expect(localClockTime(new Date(2026, 0, 1, 23, 0, 0))).toBe("23:00:00");
  });
});

describe("formatElapsed", () => {
  const SECOND_MS = 1000;

  it("shows minutes and seconds under an hour", () => {
    expect(formatElapsed((2 * MINUTE_SECONDS + 3) * SECOND_MS)).toBe("02m 03s");
    expect(formatElapsed(SECOND_MS / 2)).toBe("00m 00s");
  });

  it("counts hours past a day and past a month", () => {
    const elapsed = 25 * HOUR_SECONDS + 2 * MINUTE_SECONDS + 3;
    expect(formatElapsed(elapsed * SECOND_MS)).toBe("25h 02m 03s");
    expect(formatElapsed(31 * 24 * HOUR_SECONDS * SECOND_MS)).toBe(
      "744h 00m 00s",
    );
  });

  it("returns the placeholder for nothing elapsed", () => {
    expect(formatElapsed(0)).toBe("--");
    expect(formatElapsed(Number.NaN)).toBe("--");
  });
});

describe("isWithinLastDay", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW_SECONDS * 1000);
  });
  afterEach(() => vi.useRealTimers());

  it("is true inside the last day and false before it", () => {
    expect(isWithinLastDay(NOW_SECONDS - 23 * HOUR_SECONDS)).toBe(true);
    expect(isWithinLastDay(NOW_SECONDS - 25 * HOUR_SECONDS)).toBe(false);
    expect(isWithinLastDay(0)).toBe(false);
  });
});
