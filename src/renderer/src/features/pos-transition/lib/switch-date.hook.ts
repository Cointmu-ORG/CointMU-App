import { useTranslation } from "react-i18next";
import { SWITCH_AT_MS } from "../config/pos-transition.constants";

/**
 * The switch time in the user's language and time zone.
 * @returns The formatted date and time.
 */
export function useSwitchDateLabel(): string {
  const { i18n } = useTranslation();
  return new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(SWITCH_AT_MS);
}
