import { useEffect, useState } from "react";
import { isMinerIndexPaused } from "@/entities/miner";

/**
 * Asks once whether the block index runs. It does not start mid-run: light
 * mode on mainnet leaves it paused until phase 6 reads the gateways.
 * @returns True while the index is paused; false until the answer arrives.
 */
export function useIsIndexPaused(): boolean {
  const [isPaused, setIsPaused] = useState(false);
  useEffect(() => {
    let isCurrent = true;
    isMinerIndexPaused()
      .then((paused) => {
        if (isCurrent) setIsPaused(paused);
      })
      .catch((err: unknown) => {
        console.error("[explorer] Failed to read the index status", err);
      });
    return () => {
      isCurrent = false;
    };
  }, []);
  return isPaused;
}
