import { useEffect, useState } from "react";
import { isMinerIndexPaused } from "@/entities/miner";

/** How often a paused index is asked again: light mode starts it after the first gateway round. */
export const PAUSED_RECHECK_MS = 5_000;

/**
 * Asks whether the block index runs, and asks again while it is paused: main
 * starts it with the node or after the first gateway round, so it can start
 * mid-run.
 * @returns True while the index is paused; false until the answer arrives.
 */
export function useIsIndexPaused(): boolean {
  const [isPaused, setIsPaused] = useState(false);
  useEffect(() => {
    let isCurrent = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = (): void => {
      isMinerIndexPaused()
        .then((paused) => {
          if (!isCurrent) return;
          setIsPaused(paused);
          if (paused) timer = setTimeout(check, PAUSED_RECHECK_MS);
        })
        .catch((err: unknown) => {
          console.error("[explorer] Failed to read the index status", err);
        });
    };
    check();
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, []);
  return isPaused;
}
