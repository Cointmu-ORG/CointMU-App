import {
  Menu,
  Tray,
  nativeImage,
  type MenuItemConstructorOptions,
} from "electron";
import { join } from "node:path";
import { getShellText, fillText, onShellTextChange } from "./shellText";
import type { ShellText } from "../../bridge/types";
import { ValidatorRunState } from "../../bridge/validator-keys";
import type { NodeStatus } from "../geth/rpc/nodeStatus";
import { paintBadge } from "./trayBadge";

const TRAY_REFRESH_MS = 5_000;
const TRAY_ICON_SIZE_PX = process.platform === "win32" ? 16 : 32;

/** What the tray menu does; wired by the app entry. */
export interface TrayActions {
  readonly showWindow: () => void;
  readonly readStatus: () => Promise<NodeStatus>;
  readonly quit: () => void;
}

/**
 * @param status - The node status.
 * @param text - Localized shell text.
 * @returns The status lines shown at the top of the menu and in the tooltip.
 */
export function describeTrayStatus(
  status: NodeStatus,
  text: ShellText,
): string[] {
  if (!status.isOnline) return [text.trayOffline];
  const sync =
    status.syncPercent === null
      ? text.traySynced
      : fillText(text.traySyncing, {
          percent: Math.floor(status.syncPercent),
        });
  const lines = [sync];
  if (status.peers !== null) {
    lines.push(fillText(text.trayPeers, { count: status.peers }));
  }
  return lines;
}

const VALIDATOR_LINE: Readonly<Record<ValidatorRunState, keyof ShellText>> = {
  [ValidatorRunState.NONE]: "trayValidatorNone",
  [ValidatorRunState.WAITING_FOR_SYNC]: "trayValidatorWaitingForSync",
  [ValidatorRunState.DOPPELGANGER]: "trayValidatorDoppelganger",
  [ValidatorRunState.ACTIVE]: "trayValidatorActive",
  [ValidatorRunState.HELD]: "trayValidatorHeld",
  [ValidatorRunState.BLOCKED]: "trayValidatorBlocked",
  [ValidatorRunState.MOVED_OUT]: "trayValidatorMovedOut",
  [ValidatorRunState.EXITED]: "trayValidatorExited",
};

/**
 * @param state - The validator's run state; null when there is no key.
 * @param text - Localized shell text.
 * @returns The tray's validator line, or null (phase 14 L11).
 */
export function describeValidatorLine(
  state: ValidatorRunState | null,
  text: ShellText,
): string | null {
  return state === null ? null : text[VALIDATOR_LINE[state]];
}

/**
 * @param statusLines - From describeTrayStatus.
 * @param text - Localized shell text.
 * @param actions - The menu actions.
 * @returns The tray menu template.
 */
export function buildTrayMenuTemplate(
  statusLines: readonly string[],
  text: ShellText,
  actions: TrayActions,
): MenuItemConstructorOptions[] {
  return [
    ...statusLines.map((label) => ({ label, enabled: false })),
    { type: "separator" },
    { label: text.trayOpen, click: actions.showWindow },
    { type: "separator" },
    { label: text.trayQuit, click: actions.quit },
  ];
}

let tray: Tray | null = null;
let refreshTimer: NodeJS.Timeout | null = null;
let stopTextListener: (() => void) | null = null;
let activeActions: TrayActions | null = null;
let isStopWaiting = false;
let lastStatus: NodeStatus = {
  isOnline: false,
  syncPercent: null,
  peers: null,
};

let validatorState: ValidatorRunState | null = null;

function trayIcon(): Electron.NativeImage {
  const file = process.platform === "win32" ? "icon.ico" : "icon.png";
  return nativeImage
    .createFromPath(join(__dirname, "../../resources", file))
    .resize({ width: TRAY_ICON_SIZE_PX, height: TRAY_ICON_SIZE_PX });
}

function blockedTrayIcon(): Electron.NativeImage {
  const icon = trayIcon();
  const size = icon.getSize();
  if (size.width !== size.height) return icon;
  return nativeImage.createFromBitmap(
    paintBadge(icon.toBitmap(), size.width),
    size,
  );
}

function render(actions: TrayActions): void {
  if (!tray) return;
  const text = getShellText();
  const validatorLine = describeValidatorLine(validatorState, text);
  const lines = [
    ...(isStopWaiting
      ? [text.trayStopWaiting]
      : describeTrayStatus(lastStatus, text)),
    ...(validatorLine === null ? [] : [validatorLine]),
  ];
  tray.setToolTip(["CointMU", ...lines].join("\n"));
  tray.setContextMenu(
    Menu.buildFromTemplate(buildTrayMenuTemplate(lines, text, actions)),
  );
}

async function refresh(actions: TrayActions): Promise<void> {
  try {
    lastStatus = await actions.readStatus();
  } catch (err) {
    console.warn("[tray] Could not read the node status:", err);
    lastStatus = { ...lastStatus, isOnline: false };
  }
  render(actions);
}

/**
 * Shows the tray icon (once) and keeps its status current.
 * @param actions - The menu actions.
 */
export function showTray(actions: TrayActions): void {
  if (tray) return;
  tray = new Tray(
    validatorState === ValidatorRunState.BLOCKED
      ? blockedTrayIcon()
      : trayIcon(),
  );
  activeActions = actions;
  tray.on("click", actions.showWindow);
  stopTextListener = onShellTextChange(() => render(actions));
  render(actions);
  void refresh(actions);
  refreshTimer = setInterval(() => void refresh(actions), TRAY_REFRESH_MS);
}

/** Removes the tray icon and stops its refresh. */
export function hideTray(): void {
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = null;
  stopTextListener?.();
  stopTextListener = null;
  tray?.destroy();
  tray = null;
  activeActions = null;
}

/**
 * @param isWaiting - True while a stop waits for geth (gethStopWait.ts); the
 *   tray then shows that instead of the node status.
 */
export function setTrayStopWaiting(isWaiting: boolean): void {
  isStopWaiting = isWaiting;
  if (activeActions) render(activeActions);
}

/**
 * @param state - The validator's run state; null when there is no key. A
 *   blocked validator puts a red dot on the icon.
 */
export function setTrayValidatorState(state: ValidatorRunState | null): void {
  const wasBlocked = validatorState === ValidatorRunState.BLOCKED;
  validatorState = state;
  const isBlocked = state === ValidatorRunState.BLOCKED;
  if (tray && wasBlocked !== isBlocked) {
    tray.setImage(isBlocked ? blockedTrayIcon() : trayIcon());
  }
  if (activeActions) render(activeActions);
}

/** @returns True while the tray icon is shown. */
export function isTrayShown(): boolean {
  return tray !== null;
}
