import { statfs } from "node:fs/promises";
import { totalmem } from "node:os";
import { app, BrowserWindow, dialog } from "electron";
import { NODE_CHANNELS } from "../../bridge/ipc-channels";
import {
  NodeMode,
  type FullModeAvailability,
  type NodeBlockReason,
  type SwitchResult,
} from "../../bridge/types";
import { getShellText } from "../app/shellText";
import { startExplorerIndex } from "../explorerIndex/explorerIndexService";
import { killGethProcess } from "../geth/process/gethProcess";
import { nodeRoot } from "../geth/process/networkConfig";
import { runNodeStartup } from "../geth/process/nodeStartup";
import { ensureNodeRecovery } from "../geth/recovery/nodeRecovery";
import {
  getNodeMode,
  NODE_MODE_KEY,
  onNodeModeChange,
  setNodeMode,
} from "../network/nodeMode";
import { hasValidatorKeys } from "../nimbus/nimbusExit";
import { getBinaryPin, nodeBinRoot, verifyNodeBinary } from "../nodeBinaries";
import type { AppStore } from "../store/appStore";
import { formatDownloadSize, missingDownloadBytes } from "./fullModeDownload";
import { checkFullModeResources } from "./fullModeResources";
import { fullNodeProgress } from "./fullNodeProgress";
import { withProgress } from "./fullStartProgress";
import { checkFullStart, fullStartupSteps } from "./fullStartup";
import {
  createFullStartupDeps,
  NO_DOWNLOAD,
  startFullStack,
  type FullStartOptions,
} from "./fullStartupWiring";
import {
  hasTrackedNimbus,
  resetFullStop,
  stopCheckForRun,
  stopFullNodeNow,
} from "./fullStop";
import { startLocalNodeWatch, stopLocalNodeWatch } from "./localNodeWatch";
import {
  createNodeModeSwitcher,
  FULL_START_STOPPED,
  type FullStartOutcome,
  type SwitchDeps,
  type SwitchRequest,
} from "./nodeModeSwitch";

const DOWNLOAD_BUTTON = 0;
const CANCEL_BUTTON = 1;
const SIZE_PLACEHOLDER = "{{size}}";
/** The switch asked first (askDownload), so its start may download. */
const DOWNLOAD_AGREED: FullStartOptions = {
  confirmDownload: async () => true,
  onDownload: fullNodeProgress.download,
};

type NodeModeSwitcher = ReturnType<typeof createNodeModeSwitcher>;
let switcher: NodeModeSwitcher | null = null;

/**
 * Disk and RAM (R18) and the start refusals (chain config, bootnodes, fork
 * schedule, checkpoint) that keep full mode off now (Task C3).
 * @param store - The settings store.
 * @returns Both, for Settings and the switch.
 */
export async function checkFullModeAvailability(
  store: AppStore,
): Promise<FullModeAvailability> {
  const [resources, check] = await Promise.all([
    checkFullModeResources({
      nodeRoot: nodeRoot(),
      statfs,
      totalMemBytes: totalmem(),
    }),
    checkFullStart(createFullStartupDeps(store)),
  ]);
  return {
    resources,
    refusal: check.kind === "refused" ? check.refusal : null,
  };
}

/** Doc 2.2 step 1: the download size, asked once for both clients. */
async function askDownload(): Promise<boolean> {
  const binRoot = nodeBinRoot(app.getPath("userData"));
  const bytes = await missingDownloadBytes({
    verify: (client) => verifyNodeBinary(client, binRoot),
    archiveBytes: (client) => getBinaryPin(client).archiveBytes,
  });
  if (bytes === 0) return true;
  const text = getShellText();
  const options: Electron.MessageBoxOptions = {
    type: "question",
    title: text.fullDownloadTitle,
    message: text.fullDownloadMessage,
    detail: text.fullDownloadDetail.replace(
      SIZE_PLACEHOLDER,
      formatDownloadSize(bytes),
    ),
    buttons: [text.fullDownloadConfirm, text.fullDownloadCancel],
    defaultId: DOWNLOAD_BUTTON,
    cancelId: CANCEL_BUTTON,
    noLink: true,
  };
  const parent = BrowserWindow.getAllWindows().find(
    (win) => !win.isDestroyed() && win.isVisible(),
  );
  const result = parent
    ? await dialog.showMessageBox(parent, options)
    : await dialog.showMessageBox(options);
  return result.response === DOWNLOAD_BUTTON;
}

/** A new start clears a blocked banner first; the start shows its own. */
function startFull(
  store: AppStore,
  options: FullStartOptions,
): Promise<FullStartOutcome> {
  ensureNodeRecovery(store).resume();
  return startFullStack(store, options);
}

function switchDeps(store: AppStore): SwitchDeps {
  return {
    getMode: getNodeMode,
    setMode: setNodeMode,
    storeMode: (mode) => store.set(NODE_MODE_KEY, mode),
    checkAvailability: () => checkFullModeAvailability(store),
    askDownload,
    startFull: () => startFull(store, DOWNLOAD_AGREED),
    stopFull: () => stopFullNodeNow(killGethProcess),
    isValidatorRunning: async () =>
      hasTrackedNimbus() && (await hasValidatorKeys(nodeRoot())),
    onFullReady: startLocalNodeWatch,
    // The full stop closed the explorer index; it reopens on the gateways.
    onLight: startExplorerIndex,
  };
}

function switcherFor(store: AppStore): NodeModeSwitcher {
  switcher ??= createNodeModeSwitcher(switchDeps(store));
  return switcher;
}

/**
 * Settings → Network → Node mode and the banner's button (Tasks C1, C4).
 * @param store - The settings store.
 * @param request - The target mode and, full to light, the confirmation.
 * @returns ok, or why the mode did not change.
 */
export function switchNodeMode(
  store: AppStore,
  request: SwitchRequest,
): Promise<SwitchResult> {
  return switcherFor(store).switchTo(request);
}

/**
 * The launch-time full start behind the startup gate; a failure runs light
 * for the session and keeps full stored (R19).
 * @param store - The settings store.
 */
export function startFullAtLaunch(store: AppStore): Promise<void> {
  return switcherFor(store).startKeepingStoredMode(async () => {
    resetFullStop();
    const isStopped = stopCheckForRun();
    let reason: NodeBlockReason | null = null;
    const deps = createFullStartupDeps(store, {
      ...NO_DOWNLOAD,
      onBlock: (blocked) => {
        reason = blocked;
      },
    });
    await runNodeStartup(
      fullStartupSteps(withProgress(deps, fullNodeProgress)),
    );
    return reason === null && isStopped() ? FULL_START_STOPPED : reason;
  });
}

/**
 * Retry after a failed full start, while light mode runs (R19).
 * @param store - The settings store.
 */
export function retryFullStart(store: AppStore): Promise<void> {
  return switcherFor(store).startKeepingStoredMode(() =>
    startFull(store, NO_DOWNLOAD),
  );
}

/**
 * Tells the windows about each mode change; leaving full mode moves reads
 * to the gateways at once, before the stack has stopped.
 */
export function broadcastNodeModeChanges(): void {
  onNodeModeChange((mode) => {
    if (mode === NodeMode.LIGHT) {
      stopLocalNodeWatch();
      fullNodeProgress.clear();
    }
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) {
        win.webContents.send(NODE_CHANNELS.MODE_CHANGED, mode);
      }
    });
  });
}
