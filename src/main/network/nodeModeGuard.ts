import { IpcErrorCode } from "../../bridge/types";
import { getNodeMode, NodeMode } from "./nodeMode";

/**
 * Refuses a geth-only action (restart, chain data move, resync, bootnodes) in
 * light mode, where no local node runs and the UI hides them (design 1.5).
 * @throws {Error} LIGHT_MODE in light mode.
 */
export function assertFullNodeMode(): void {
  if (getNodeMode() !== NodeMode.FULL) {
    throw new Error(IpcErrorCode.LIGHT_MODE);
  }
}
