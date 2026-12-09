import { delimiter, isAbsolute, relative, sep } from "node:path";

// AppRun (electron-builder) prepends the mount to these.
const MOUNT_SEARCH_PATH_VARS = ["PATH", "LD_LIBRARY_PATH"] as const;

function isInside(dir: string, target: string): boolean {
  const rel = relative(dir, target);
  return (
    rel === "" ||
    (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
  );
}

/**
 * An AppImage sets APPIMAGE and APPDIR for its own process, and both leak into
 * anything it launches (e.g. the .deb build started from it), so the app only
 * counts as running from the mount when its resources lie inside APPDIR.
 * @returns The mount folder (APPDIR), or null when not running from one.
 */
export function appImageMountDir(
  env: NodeJS.ProcessEnv,
  resourcesPath: string,
  platform: NodeJS.Platform,
): string | null {
  const { APPIMAGE, APPDIR } = env;
  if (platform !== "linux" || !APPIMAGE || !APPDIR) return null;
  return isInside(APPDIR, resourcesPath) ? APPDIR : null;
}

/**
 * @returns A copy of `env` whose PATH and LD_LIBRARY_PATH no longer name any
 *   folder inside the mount; a variable left empty is removed.
 */
export function envWithoutMount(
  env: NodeJS.ProcessEnv,
  mountDir: string,
): NodeJS.ProcessEnv {
  const result = { ...env };
  for (const name of MOUNT_SEARCH_PATH_VARS) {
    const value = env[name];
    if (value === undefined) continue;
    const kept = value
      .split(delimiter)
      .filter((entry) => !isAbsolute(entry) || !isInside(mountDir, entry))
      .join(delimiter);
    if (kept) result[name] = kept;
    else delete result[name];
  }
  return result;
}

/**
 * The environment for a node client. From an AppImage, the client (a binary
 * in the userData cache) must not load the mount's libraries, and must not
 * depend on a mount that goes away when the app ends.
 * @returns `env` without the AppImage mount, or `env` itself outside one.
 */
export function nodeClientEnv(
  env: NodeJS.ProcessEnv,
  resourcesPath: string,
  platform: NodeJS.Platform,
): NodeJS.ProcessEnv {
  const mountDir = appImageMountDir(env, resourcesPath, platform);
  return mountDir === null ? env : envWithoutMount(env, mountDir);
}
