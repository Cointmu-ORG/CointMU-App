import { UpdateNoticeKind, type UpdateNotice } from "@bridge/update-notice";
import { formatDateTime } from "@/shared/lib";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
// A unit is used from two of it on, so the countdown never says "in 1 day"
// for anything between 24 and 48 hours.
const MIN_UNITS = 2;

/** An i18n key and its values. */
export interface NoticeMessage {
  readonly key: string;
  readonly values: Readonly<Record<string, string>>;
}

/** @returns E.g. "in 3 days" or "5 hours ago", in the UI language. */
function relativeTime(atMs: number, nowMs: number, locale: string): string {
  const leftMs = atMs - nowMs;
  const format = new Intl.RelativeTimeFormat(locale);
  if (Math.abs(leftMs) >= MIN_UNITS * DAY_MS) {
    return format.format(Math.trunc(leftMs / DAY_MS), "day");
  }
  if (Math.abs(leftMs) >= MIN_UNITS * HOUR_MS) {
    return format.format(Math.trunc(leftMs / HOUR_MS), "hour");
  }
  return format.format(Math.trunc(leftMs / MINUTE_MS), "minute");
}

/**
 * @param notice - The notice.
 * @param nowMs - The current time, for the countdown.
 * @param locale - i18n.language.
 * @returns The banner's text.
 */
export function noticeMessageOf(
  notice: UpdateNotice,
  nowMs: number,
  locale: string,
): NoticeMessage {
  const timeValues = (atMs: number): { date: string; left: string } => ({
    date: formatDateTime(atMs, locale),
    left: relativeTime(atMs, nowMs, locale),
  });
  if (notice.kind === UpdateNoticeKind.MANDATORY) {
    const { minAppVersion, deadlineMs } = notice;
    return {
      key:
        deadlineMs > nowMs
          ? "node:updateNotice.mandatory"
          : "node:updateNotice.mandatoryPassed",
      values: { version: minAppVersion, ...timeValues(deadlineMs) },
    };
  }
  const { name, atMs } = notice.fork;
  // A fork with no readable epoch has no date to show (R17 fails closed).
  if (atMs === null) {
    return { key: "node:updateNotice.forkUnknown", values: { fork: name } };
  }
  return {
    key:
      atMs > nowMs ? "node:updateNotice.fork" : "node:updateNotice.forkPassed",
    values: { fork: name, ...timeValues(atMs) },
  };
}
