import { type JSX } from "react";
import { SyncProgress, useSyncStatus } from "@/features/node-status";

interface NodeSyncCardProps {
  isConnected: boolean;
}

/**
 * The node's sync progress (peers, waiting, blocks and ETA) while the node is
 * reachable and not yet synced; nothing once it is synced.
 * @param props - Whether the node answers.
 * @returns The card, or null.
 */
function NodeSyncCard({ isConnected }: NodeSyncCardProps): JSX.Element | null {
  const sync = useSyncStatus();
  if (!isConnected || sync.status === "synced") return null;
  return (
    <div
      className="rounded-2xl bg-slate-900 border border-slate-800 px-5 pt-3 pb-4"
      aria-live="polite"
    >
      <SyncProgress sync={sync} />
    </div>
  );
}

export { NodeSyncCard };
