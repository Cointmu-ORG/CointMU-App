import { type JSX } from "react";
import {
  GatewayNodeStatus,
  SyncProgress,
  useSyncStatus,
} from "@/features/node-status";
import { useIsFullNodeMode } from "@/shared/model";

interface NodeSyncCardProps {
  isConnected: boolean;
}

const CARD_CLASS =
  "rounded-2xl bg-slate-900 border border-slate-800 px-5 pt-3 pb-4";

/**
 * Full mode: the local node's sync progress (peers, waiting, blocks and ETA)
 * while it is reachable and not yet synced; nothing once it is synced. Light
 * mode: the CointMU server the app reads from (design 1.5, B3).
 * @param props - Whether the node answers.
 * @returns The card, or null.
 */
function NodeSyncCard({ isConnected }: NodeSyncCardProps): JSX.Element | null {
  const isFull = useIsFullNodeMode();
  if (isFull) return <LocalSyncCard isConnected={isConnected} />;
  return (
    <div className={CARD_CLASS} aria-live="polite">
      <GatewayNodeStatus />
    </div>
  );
}

// Its own component so light mode never polls the local sync state.
function LocalSyncCard({ isConnected }: NodeSyncCardProps): JSX.Element | null {
  const sync = useSyncStatus();
  if (!isConnected || sync.status === "synced") return null;
  return (
    <div className={CARD_CLASS} aria-live="polite">
      <SyncProgress sync={sync} />
    </div>
  );
}

export { NodeSyncCard };
