/** The local Nimbus keymanager of this install (N11: 127.0.0.1, main only). */
import { nodeRoot } from "../geth/process/networkConfig";
import { getNimbusPorts } from "../geth/process/ports";
import { getActiveProfile } from "../network/activeNetwork";
import { getNodeMode, NodeMode } from "../network/nodeMode";
import {
  createKeymanagerClient,
  type KeymanagerClient,
} from "../nimbus/keymanagerClient";
import { hasTrackedNimbus } from "./fullStop";
import { nodeFilePaths } from "./nodeFiles";

/** @returns The client; its token never leaves main. */
export function appKeymanagerClient(): KeymanagerClient {
  return createKeymanagerClient({
    port: () => getNimbusPorts().keymanager,
    tokenPath: nodeFilePaths(nodeRoot(), getActiveProfile().id)
      .keymanagerTokenPath,
    fetch,
  });
}

/** @returns True while a full-mode Nimbus runs or starts. */
export function isFullNimbusRunning(): boolean {
  return getNodeMode() === NodeMode.FULL && hasTrackedNimbus();
}

/** @returns The client while full mode runs Nimbus, else null. */
export function runningKeymanager(): KeymanagerClient | null {
  return isFullNimbusRunning() ? appKeymanagerClient() : null;
}
