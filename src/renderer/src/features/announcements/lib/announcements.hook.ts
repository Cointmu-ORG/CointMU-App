import { useCallback, useEffect, useState } from "react";
import type { Announcement } from "@bridge/types";
import {
  dismissAnnouncement,
  hasAnnouncementFeed,
  listAnnouncements,
} from "../api/announcements.service";

// Main fetches the feed every few hours; this only re-reads its time window.
const POLL_INTERVAL_MS = 60_000;

/** The announcements to show, and a way to dismiss one. */
export interface AnnouncementsState {
  readonly announcements: readonly Announcement[];
  /** False until the signed feed answers, and always without one. */
  readonly hasFeed: boolean;
  readonly dismiss: (id: string) => void;
}

/**
 * Follows the announcements main selected for this app. A failed read keeps
 * what is shown; the banner never surfaces an error.
 * @returns The current announcements and a dismiss action.
 */
export function useAnnouncements(): AnnouncementsState {
  const [announcements, setAnnouncements] = useState<readonly Announcement[]>(
    [],
  );
  // Starts true so the fallback does not flash before main first answers.
  const [hasFeed, setHasFeed] = useState(true);

  useEffect(() => {
    let isMounted = true;
    const load = (): void => {
      Promise.all([listAnnouncements(), hasAnnouncementFeed()])
        .then(([next, isFeedAnswered]) => {
          if (!isMounted) return;
          setAnnouncements(next);
          setHasFeed(isFeedAnswered);
        })
        .catch((err: unknown) => {
          console.warn("[announcements] Failed to read announcements", err);
        });
    };
    load();
    const timer = setInterval(load, POLL_INTERVAL_MS);
    return () => {
      isMounted = false;
      clearInterval(timer);
    };
  }, []);

  const dismiss = useCallback((id: string): void => {
    setAnnouncements((current) => current.filter((item) => item.id !== id));
    dismissAnnouncement(id).catch((err: unknown) => {
      console.warn("[announcements] Failed to save the dismissal", err);
    });
  }, []);

  return { announcements, hasFeed, dismiss };
}
