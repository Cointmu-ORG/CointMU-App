import { type JSX } from "react";
import {
  GatewayNodeStatus,
  SyncProgress,
  useSyncStatus,
} from "@/features/node-status";
import { ValidatorRunStateRow } from "@/features/validator-keys";
import { useIsFullNodeMode } from "@/shared/model";

const CARD_CLASS =
  "rounded-2xl bg-slate-900 border border-slate-800 px-5 pt-3 pb-4";

/**
 * Full mode: the local node's sync progress (peers, waiting, blocks and ETA)
 * until it is synced, also without a server connection. Light mode: the
 * CointMU server the app reads from (design 1.5, B3). Full mode also shows
 * what the validator key does (phase 14 L8).
 * @returns The card.
 */
function NodeSyncCard(): JSX.Element {
  const isFull = useIsFullNodeMode();
  if (isFull)
    return (
      <>
        <LocalSyncCard />
        <ValidatorRunStateRow className={CARD_CLASS} />
      </>
    );
  return (
    <div className={CARD_CLASS} aria-live="polite">
      <GatewayNodeStatus />
    </div>
  );
}

// Its own component so light mode never polls the local sync state.
function LocalSyncCard(): JSX.Element | null {
  const sync = useSyncStatus();
  if (sync === null || sync.status === "synced") return null;
  return (
    <div className={CARD_CLASS} aria-live="polite">
      <SyncProgress sync={sync} />
    </div>
  );
}

export { NodeSyncCard };
