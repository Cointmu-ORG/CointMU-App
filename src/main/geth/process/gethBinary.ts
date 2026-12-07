import { app } from "electron";
import { join } from "path";
import { prepareGethLaunch, type GethLaunch } from "./gethBinaryCopy";

/**
 * Resolves where the geth binary for this platform lives: resources/bin/<os>.
 * 2.0 no longer ships geth there (N19); the Windows folder still holds
 * geth-supervisor.exe, which supervisorFor() finds next to this path.
 * @returns {string} The absolute filesystem path to the geth executable.
 */
export function resolveGethBinaryPath(): string {
  const platformDir =
    process.platform === "win32"
      ? "win"
      : process.platform === "darwin"
        ? "mac"
        : "linux";
  const binaryName = process.platform === "win32" ? "geth.exe" : "geth";
  if (app.isPackaged) {
    return join(process.resourcesPath, "bin", platformDir, binaryName);
  }
  return join(app.getAppPath(), "resources", "bin", platformDir, binaryName);
}

/**
 * Resolves the geth to spawn and its environment: on an AppImage a verified
 * copy outside the mount, else the binary at resolveGethBinaryPath (see
 * prepareGethLaunch). Call it before every spawn; it re-checks the copy each
 * time.
 * @returns {Promise<GethLaunch>} The executable and environment for spawn().
 */
export function resolveGethLaunch(): Promise<GethLaunch> {
  return prepareGethLaunch({
    bundledPath: resolveGethBinaryPath(),
    userDataDir: app.getPath("userData"),
    resourcesPath: process.resourcesPath,
    env: process.env,
    platform: process.platform,
  });
}
