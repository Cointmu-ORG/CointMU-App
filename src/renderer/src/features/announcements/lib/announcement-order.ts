import { AnnouncementType, type Announcement } from "@bridge/types";

/** How many announcements show before the rest fold behind "+N more". */
export const MAX_VISIBLE_ANNOUNCEMENTS = 3;

// Most urgent first; lower shows higher.
const TYPE_RANK: Readonly<Record<AnnouncementType, number>> = {
  [AnnouncementType.WARNING]: 0,
  [AnnouncementType.MAINTENANCE]: 1,
  [AnnouncementType.UPDATE]: 2,
  [AnnouncementType.INFO]: 3,
};

/**
 * @param announcements - Announcements in feed order.
 * @returns A copy, warnings first, then maintenance, update and info; feed
 *   order within a type (Array.prototype.sort is stable).
 */
export function orderAnnouncements(
  announcements: readonly Announcement[],
): Announcement[] {
  return [...announcements].sort(
    (a, b) => TYPE_RANK[a.type] - TYPE_RANK[b.type],
  );
}
