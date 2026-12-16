import { killGethProcess } from "../geth/process/gethProcess";
import { stopFullNodeNow } from "./fullStop";

/**
 * Stops the node for a quit or an update: Nimbus first, then geth (design
 * 2.3). In light mode no Nimbus is tracked unless a switch to light is still
 * stopping it, so this joins that stop; killGethProcess also closes the
 * explorer index.
 */
export function stopNode(): Promise<void> {
  return stopFullNodeNow(killGethProcess);
}
