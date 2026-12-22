import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  dispatchNotification,
  useNotificationStore,
} from "@/entities/notification";

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

/**
 * Tells the user how long the validator was offline while the computer slept
 * (phase 15 O9): on each report from main, and once at start for a sleep that
 * ended while no window was open.
 */
export function useValidatorSleepReport(): void {
  const { t } = useTranslation(["staking"]);
  useEffect(() => {
    const show = async (): Promise<void> => {
      // The stored history would replace a notification added before it loads.
      await useNotificationStore.getState().hydrate();
      const sleptMs = await window.api.validatorKeys.takeSleepMs();
      if (sleptMs === null) return;
      const total = Math.floor(sleptMs / MS_PER_MINUTE);
      const hours = Math.floor(total / MINUTES_PER_HOUR);
      const minutes = total % MINUTES_PER_HOUR;
      dispatchNotification(
        "info",
        t("staking:online.sleptTitle"),
        hours === 0
          ? t("staking:online.sleptMinutes", { minutes })
          : t("staking:online.sleptHours", { hours, minutes }),
      );
    };
    const run = (): void => {
      show().catch((err: unknown) => {
        console.error("Failed to show the validator's sleep", err);
      });
    };
    run();
    return window.api.validatorKeys.onSleepReport(run);
  }, [t]);
}
