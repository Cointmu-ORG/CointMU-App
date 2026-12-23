import { useEffect, useState } from "react";
import type { UpdateNotice } from "@bridge/update-notice";

/** @returns The notices main says apply now, kept current. */
export function useUpdateNotices(): readonly UpdateNotice[] {
  const [notices, setNotices] = useState<readonly UpdateNotice[]>([]);

  useEffect(() => {
    let isSuperseded = false;
    const unsubscribe = window.api.updateNotice.onChanged((next) => {
      // A pushed change is newer than the first read.
      isSuperseded = true;
      setNotices(next);
    });
    window.api.updateNotice
      .list()
      .then((first) => {
        if (!isSuperseded) setNotices(first);
      })
      .catch((err: unknown) => {
        console.error("[update-notice] Failed to read the notices", err);
      });
    return () => {
      isSuperseded = true;
      unsubscribe();
    };
  }, []);

  return notices;
}
