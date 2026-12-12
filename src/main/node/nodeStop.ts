import { killGethProcess } from "../geth/process/gethProcess";
import { getNodeMode, NodeMode } from "../network/nodeMode";
import { stopFullNodeNow } from "./fullStop";

/**
 * Stops the node for a quit or an update: in full mode Nimbus first, then
 * geth (design 2.3); in light mode killGethProcess (no geth runs; it also
 * closes the explorer index).
 */
export function stopNode(): Promise<void> {
  return getNodeMode() === NodeMode.FULL
    ? stopFullNodeNow(killGethProcess)
    : killGethProcess();
}
