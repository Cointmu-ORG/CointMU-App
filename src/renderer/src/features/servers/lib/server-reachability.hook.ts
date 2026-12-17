import { useEffect, useState } from "react";
import type { ServerReachability } from "@bridge/types";
import {
  getServerReachability,
  subscribeServerReachability,
} from "../api/servers.service";

/**
 * Follows whether the CointMU servers answer. Main is the source of truth;
 * the app's regular reads keep it current.
 * @returns The current reachability, "unknown" until main answers.
 */
export function useServerReachability(): ServerReachability {
  const [state, setState] = useState<ServerReachability>("unknown");

  useEffect(() => {
    let isSubscribed = true;
    const unsubscribe = subscribeServerReachability(setState);
    getServerReachability()
      .then((current) => {
        if (isSubscribed) setState(current);
      })
      .catch((err: unknown) => {
        console.error("[servers] Failed to read the server reachability", err);
      });
    return () => {
      isSubscribed = false;
      unsubscribe();
    };
  }, []);

  return state;
}
