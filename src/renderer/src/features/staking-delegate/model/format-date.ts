const MS_PER_SECOND = 1_000;

/** @returns A unix-seconds time as a short local date and time. */
export function formatEventTime(seconds: number, locale: string): string {
  return new Date(seconds * MS_PER_SECOND).toLocaleString(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
