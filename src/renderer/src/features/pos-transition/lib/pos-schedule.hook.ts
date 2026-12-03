import { useEffect, useState } from "react";
import { DEFAULT_POS_SCHEDULE, type PosSchedule } from "@bridge/pos-schedule";
import {
  getPosSchedule,
  subscribePosSchedule,
} from "../api/pos-schedule.service";

/**
 * The PoW to PoS schedule main computed. Starts from the build's schedule,
 * so nothing flickers before main answers, then follows main's changes.
 * @returns The effective schedule.
 */
export function usePosSchedule(): PosSchedule {
  const [schedule, setSchedule] = useState<PosSchedule>(DEFAULT_POS_SCHEDULE);
  useEffect(() => {
    let isCurrent = true;
    let hasEvent = false;
    const unsubscribe = subscribePosSchedule((next) => {
      hasEvent = true;
      setSchedule(next);
    });
    void getPosSchedule()
      .then((next) => {
        // A change event that came first is newer than this answer.
        if (isCurrent && !hasEvent) setSchedule(next);
      })
      .catch((err: unknown) => {
        console.warn("[pos-transition] Schedule unavailable", err);
      });
    return () => {
      isCurrent = false;
      unsubscribe();
    };
  }, []);
  return schedule;
}
