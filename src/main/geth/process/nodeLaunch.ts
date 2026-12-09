import { app } from "electron";
import { join } from "node:path";
import {
  NodeBinaryError,
  nodeBinRoot,
  verifyNodeBinary,
  type NodeClient,
} from "../../nodeBinaries";
import { nodeClientEnv } from "./appImageEnv";
import { SUPERVISOR_EXECUTABLE } from "./nodeSupervisor";

/** The node client to spawn and the environment to give it. */
export interface NodeLaunch {
  binaryPath: string;
  env: NodeJS.ProcessEnv;
}

/**
 * @returns Where node-supervisor.exe ships: resources/bin/win (Windows only;
 *   elsewhere the path is never used).
 */
export function resolveSupervisorPath(): string {
  const resources = app.isPackaged
    ? process.resourcesPath
    : join(app.getAppPath(), "resources");
  return join(resources, "bin", "win", SUPERVISOR_EXECUTABLE);
}

/**
 * The check before every spawn of geth or Nimbus (doc 2.2 step 5): the pinned
 * binary in `<userData>/node/bin`, its sha256 checked again. Nothing is
 * downloaded here; that needs the user's yes (phase 10).
 * @param client - geth or nimbus.
 * @returns The verified binary and its environment, or null when it is not
 *   installed or does not match its pin (logged; the caller must not spawn).
 * @throws What verifyNodeBinary throws other than a NodeBinaryError.
 */
export async function resolveNodeLaunch(
  client: NodeClient,
): Promise<NodeLaunch | null> {
  try {
    const binaryPath = await verifyNodeBinary(
      client,
      nodeBinRoot(app.getPath("userData")),
    );
    return {
      binaryPath,
      env: nodeClientEnv(process.env, process.resourcesPath, process.platform),
    };
  } catch (err) {
    if (!(err instanceof NodeBinaryError)) throw err;
    console.warn(
      `[node:spawn] ${client} not started: ${err.code}`,
      err.message,
    );
    return null;
  }
}
