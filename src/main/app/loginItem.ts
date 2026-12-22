import { app } from "electron";
import { homedir } from "node:os";
import type { AppStore } from "../store/appStore";
import {
  autostartFilePath,
  isAutostartEnabled,
  removeAutostart,
  writeAutostart,
} from "./xdgAutostart";

// Added to the Windows login entry when Open in background is on; a launch
// that carries it starts minimized.
const BACKGROUND_ARG = "--open-in-background";
const LAUNCH_AT_LOGIN_KEY = "general.launchAtLogin";

/**
 * Only the installed app: in development the entry would start a bare
 * Electron.
 * @returns True when the login item settings apply.
 */
export function isLoginItemSupported(): boolean {
  return (
    app.isPackaged && ["win32", "darwin", "linux"].includes(process.platform)
  );
}

function loginItemArgs(store: AppStore): string[] {
  return process.platform === "win32" && store.get("general.openInBackground")
    ? [BACKGROUND_ARG]
    : [];
}

function linuxEntry(): string {
  return autostartFilePath(process.env, homedir());
}

/** The AppImage file itself: its executable sits in a mount that goes away. */
function linuxProgram(): string {
  return process.env["APPIMAGE"] ?? process.execPath;
}

/**
 * Points an enabled Linux entry at another program; one that is off stays
 * off. Never throws: startup and the updater go on without it.
 * @param program - The file to start at login.
 * @returns Whether the app starts at login.
 */
export function repointLoginItem(program: string): boolean {
  if (!isLoginItemSupported() || process.platform !== "linux") return false;
  try {
    const entry = linuxEntry();
    if (!isAutostartEnabled(entry)) return false;
    writeAutostart(entry, program);
    return true;
  } catch (err) {
    console.error("[login] Could not update the autostart entry:", err);
    return false;
  }
}

/**
 * Makes Launch at login show what the OS will do. The setting was saved but
 * never applied up to 1.7.4, so its stored default (on) is not trusted: the OS
 * entry is.
 * @param store - The settings store.
 * @returns {void}
 */
export function syncLoginItemFromOs(store: AppStore): void {
  if (!isLoginItemSupported()) return;
  if (process.platform === "linux") {
    store.set(LAUNCH_AT_LOGIN_KEY, repointLoginItem(linuxProgram()));
    return;
  }
  const { openAtLogin } = app.getLoginItemSettings({
    args: loginItemArgs(store),
  });
  store.set(LAUNCH_AT_LOGIN_KEY, openAtLogin);
}

function applyLinux(store: AppStore): void {
  const isWanted = Boolean(store.get(LAUNCH_AT_LOGIN_KEY));
  try {
    if (isWanted) writeAutostart(linuxEntry(), linuxProgram());
    else removeAutostart(linuxEntry());
  } catch (err) {
    store.set(LAUNCH_AT_LOGIN_KEY, !isWanted);
    throw err;
  }
}

/**
 * Writes Launch at login and Open in background (Windows) to the OS.
 * @param store - The settings store.
 * @throws When the Linux entry cannot be changed; the setting is then taken back.
 */
export function applyLoginItem(store: AppStore): void {
  if (!isLoginItemSupported()) return;
  if (process.platform === "linux") {
    applyLinux(store);
    return;
  }
  app.setLoginItemSettings({
    openAtLogin: Boolean(store.get(LAUNCH_AT_LOGIN_KEY)),
    args: loginItemArgs(store),
  });
}

/** @returns True when Windows started this instance from the background login entry. */
export function wasOpenedInBackground(): boolean {
  return process.argv.includes(BACKGROUND_ARG);
}
