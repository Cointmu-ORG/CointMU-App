import { STATS_POLL_INTERVAL_MS } from "../config/node-status.constants";
import { useEffect, useRef, useState } from "react";
import { getFullNodeProgress } from "@/shared/api";
import {
  INITIAL_SYNC_TRACKER,
  deriveSyncStatus,
} from "../model/sync-status.util";
import type { SyncStatus, SyncTracker } from "../model/sync-status.types";

/**
 * Hook that follows what main says about the local node (#261), carrying the
 * block-rate window between polls. Never a server's state.
 * @returns The current sync status; null before the first answer and while
 *   no full node runs.
 */
function useSyncStatus(): SyncStatus | null {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const trackerRef = useRef<SyncTracker>(INITIAL_SYNC_TRACKER);

  useEffect(() => {
    let mounted = true;

    const poll = async (): Promise<void> => {
      try {
        const progress = await getFullNodeProgress();
        if (!mounted) return;
        const step =
          progress &&
          deriveSyncStatus(trackerRef.current, progress, Date.now());
        trackerRef.current = step?.tracker ?? INITIAL_SYNC_TRACKER;
        setStatus(step?.status ?? null);
      } catch (err) {
        console.error("[node-status] Progress read failed", err);
      }
    };

    void poll();
    const intervalId = setInterval(() => void poll(), STATS_POLL_INTERVAL_MS);

    return (): void => {
      mounted = false;
      clearInterval(intervalId);
    };
  }, []);

  return status;
}

export { useSyncStatus };
