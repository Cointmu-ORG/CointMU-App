import type { Announcement } from "@bridge/types";

/** @returns The announcements main verified and selected for this app now. */
export function listAnnouncements(): Promise<Announcement[]> {
  return window.api.announcements.list();
}

/**
 * Hides a dismissible announcement for good; main ignores any other id.
 * @param id - The announcement's id.
 */
export function dismissAnnouncement(id: string): Promise<void> {
  return window.api.announcements.dismiss(id);
}
