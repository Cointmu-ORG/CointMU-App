import type { PosSchedule } from "@bridge/pos-schedule";

/** @returns The effective PoW to PoS schedule main computed. */
export function getPosSchedule(): Promise<PosSchedule> {
  return window.api.announcements.getPosSchedule();
}

/**
 * Listens for schedule changes from a newer verified feed.
 * @param callback - Receives the new schedule.
 * @returns The unsubscribe function.
 */
export function subscribePosSchedule(
  callback: (schedule: PosSchedule) => void,
): () => void {
  return window.api.announcements.onPosScheduleChanged(callback);
}
