import { app, type BrowserWindow } from "electron";
import { CloseAction } from "../../bridge/setting-values";
import { readNodeStatus } from "../geth/rpc/nodeStatus";
import { getRpcPort } from "../geth/process/ports";
import type { AppStore } from "../store/appStore";
import { isValidatorRunning } from "../../bridge/validator-keys";
import {
  hideTray,
  isTrayShown,
  onTrayValidatorState,
  showTray,
  type TrayActions,
} from "./tray";
import { detectTraySupport } from "./traySupport";

const CLOSE_ACTION_KEY = "general.closeAction";

/**
 * @param win - The main window.
 */
export function showWindow(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/**
 * Shows the tray while the close button is set to hide to the tray or the
 * validator runs (phase 15 O2), and only where a tray can be shown; elsewhere
 * close quits (the window's close handler only hides it while the tray is
 * shown).
 * @param store - The settings store.
 * @param win - The main window.
 * @returns Resolves to whether this desktop supports a tray.
 */
export async function setupTray(
  store: AppStore,
  win: BrowserWindow,
): Promise<boolean> {
  const isSupported = await detectTraySupport(process.platform);
  const actions: TrayActions = {
    showWindow: () => showWindow(win),
    readStatus: () => readNodeStatus(getRpcPort()),
    quit: () => app.quit(),
  };
  let isValidatorOn = false;
  const apply = (): void => {
    // Without its tray a hidden window could not come back.
    const isWindowInTray =
      isTrayShown() && !win.isDestroyed() && !win.isVisible();
    const isWanted =
      isValidatorOn ||
      isWindowInTray ||
      store.get(CLOSE_ACTION_KEY) === CloseAction.TRAY;
    if (isSupported && isWanted) showTray(actions);
    else hideTray();
  };
  apply();
  store.onDidChange(CLOSE_ACTION_KEY, apply);
  win.on("show", apply);
  onTrayValidatorState((state) => {
    isValidatorOn = isValidatorRunning(state);
    apply();
  });
  return isSupported;
}
