import { useTranslation } from "react-i18next";

/**
 * The switch time in the user's language and time zone.
 * @param switchAtMs - The switch time, or null while it is to be announced.
 * @returns The formatted date and time, or null without a date.
 */
export function useSwitchDateLabel(switchAtMs: number | null): string | null {
  const { i18n } = useTranslation();
  if (switchAtMs === null) return null;
  return new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(switchAtMs);
}
