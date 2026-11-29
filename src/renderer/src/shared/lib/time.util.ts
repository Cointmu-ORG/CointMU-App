import { TimeFormat, useDisplayPrefs } from "@/shared/model";

const IDLE_DURATION_PLACEHOLDER = "--";
const MILLISECONDS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 60 * SECONDS_PER_MINUTE;

/** Largest unit first: an age uses the first unit it reaches. */
const RELATIVE_TIME_UNITS: ReadonlyArray<{
  unit: Intl.RelativeTimeFormatUnit;
  seconds: number;
}> = [
  { unit: "year", seconds: 365 * 24 * 60 * 60 },
  { unit: "month", seconds: 30 * 24 * 60 * 60 },
  { unit: "day", seconds: 24 * 60 * 60 },
  { unit: "hour", seconds: 60 * 60 },
  { unit: "minute", seconds: 60 },
];

/**
 * Left-pads a numeric value to two digits for fixed-width clock display.
 * @param {any} value - The number to pad.
 * @returns {any} A two-character zero-padded string.
 */
function padTwo(value: number): string {
  return value.toString().padStart(2, "0");
}

/**
 * Formats an elapsed duration in milliseconds into a compact clock string.
 * Hours are only shown once the elapsed time reaches one hour, otherwise a
 * minutes and seconds layout is used.
 * @param {any} elapsedMs - The elapsed duration in milliseconds.
 * @returns {any} A formatted duration string such as '1h 02m 03s' or '02m 03s'.
 */
function formatElapsed(elapsedMs: number): string {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) {
    return IDLE_DURATION_PLACEHOLDER;
  }

  const totalSeconds = Math.floor(elapsedMs / MILLISECONDS_PER_SECOND);
  const totalHours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
  const minutes =
    Math.floor(totalSeconds / SECONDS_PER_MINUTE) % SECONDS_PER_MINUTE;
  const seconds = totalSeconds % SECONDS_PER_MINUTE;

  if (totalHours > 0) {
    return `${totalHours}h ${padTwo(minutes)}m ${padTwo(seconds)}s`;
  }

  return `${padTwo(minutes)}m ${padTwo(seconds)}s`;
}

/**
 * Formats a Unix timestamp expressed in seconds as a relative age in the given
 * language, rounded down to the largest whole unit (e.g. 'now', '5 seconds ago',
 * 'vor 3 Minuten', 'yesterday'). Intl picks the plural form for each language.
 * @param timestampSeconds - The Unix timestamp in seconds.
 * @param locale - BCP 47 language tag, usually i18n.language.
 * @returns The relative age, or '--' for a missing timestamp.
 */
function formatAge(timestampSeconds: number, locale: string): string {
  if (!Number.isFinite(timestampSeconds) || timestampSeconds <= 0) {
    return IDLE_DURATION_PLACEHOLDER;
  }

  const ageSeconds = Math.max(
    0,
    Math.floor(Date.now() / MILLISECONDS_PER_SECOND - timestampSeconds),
  );
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const match = RELATIVE_TIME_UNITS.find(
    ({ seconds }) => ageSeconds >= seconds,
  );
  if (!match) return format.format(-ageSeconds, "second");
  return format.format(-Math.floor(ageSeconds / match.seconds), match.unit);
}

/**
 * @returns The 12/24-hour override from Settings → Appearance, or nothing
 *   to follow the language.
 */
function clockOptions(): Pick<Intl.DateTimeFormatOptions, "hour12"> {
  const format = useDisplayPrefs.getState().timeFormat;
  if (format === TimeFormat.AUTO) return {};
  return { hour12: format === TimeFormat.H12 };
}

/**
 * Formats a timestamp as a medium date with a short time in the given
 * language (e.g. 'Oct 24, 2026, 1:05 PM', '2026/10/24 13:05'), in the
 * clock style chosen in Settings → Appearance.
 * @param timestampMs - Milliseconds since the epoch.
 * @param locale - BCP 47 language tag, usually i18n.language.
 * @returns The formatted date and time.
 */
function formatDateTime(timestampMs: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    ...clockOptions(),
  }).format(timestampMs);
}

/**
 * Formats the time of day with seconds, in the chosen clock style.
 * @param timestampMs - Milliseconds since the epoch.
 * @param locale - BCP 47 language tag, usually i18n.language.
 * @returns The formatted time, e.g. '1:05:09 PM' or '13:05:09'.
 */
function formatTime(timestampMs: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeStyle: "medium",
    ...clockOptions(),
  }).format(timestampMs);
}

/**
 * Determines whether a Unix timestamp expressed in seconds falls within the
 * last 24 hours relative to now.
 * @param {any} timestampSeconds - The Unix timestamp in seconds.
 * @returns {any} True when the timestamp is newer than 24 hours ago.
 */
function isWithinLastDay(timestampSeconds: number): boolean {
  if (!Number.isFinite(timestampSeconds) || timestampSeconds <= 0) {
    return false;
  }

  const dayAgo = daysBefore(new Date(), 1);
  return timestampSeconds * MILLISECONDS_PER_SECOND > dayAgo.getTime();
}

/**
 * Steps back whole calendar days in local time, so a DST change keeps the
 * time of day.
 * @param date - The date to start from; it is not changed.
 * @param days - How many days to go back.
 * @returns A new date that many days earlier.
 */
function daysBefore(date: Date, days: number): Date {
  const earlier = new Date(date);
  earlier.setDate(earlier.getDate() - days);
  return earlier;
}

/**
 * Keys a date by its local calendar day. UTC (toISOString) would move blocks
 * found near midnight to the neighbouring day.
 * @param date - The date to key.
 * @returns The local day as 'yyyy-MM-dd'.
 */
function localDayKey(date: Date): string {
  const month = padTwo(date.getMonth() + 1);
  return `${date.getFullYear()}-${month}-${padTwo(date.getDate())}`;
}

/**
 * @param date - The date to format.
 * @returns The local time of day as 'HH:mm:ss', 24-hour.
 */
function localClockTime(date: Date): string {
  const hours = padTwo(date.getHours());
  return `${hours}:${padTwo(date.getMinutes())}:${padTwo(date.getSeconds())}`;
}

export {
  formatElapsed,
  formatAge,
  formatDateTime,
  formatTime,
  isWithinLastDay,
  daysBefore,
  localDayKey,
  localClockTime,
};
