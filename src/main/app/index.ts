// Must stay the first import: see bootstrap.ts for why the evaluation order matters.
import "./bootstrap";
import { app, BrowserWindow, session } from "electron";
import { registerCryptoHandlers } from "../wallet/crypto";
import { registerSystemHandlers } from "./system";
import { initUpdater } from "./updater";
import { registerRendererRpcHandler } from "../ipc/rendererRpc";
import { startExtensionSyncServer } from "../extension/extensionSyncServer";
import { registerDiagnosticsHandlers } from "../diagnostics/diagnosticsIpc";
import { getRpcPort, resolveGethPorts } from "../geth/process/ports";
import { loadNetworkId, setDataRoot } from "../geth/process/networkConfig";
import { storedDataRoot } from "../geth/process/chainDataMove";
import { registerChainDataHandlers } from "../ipc/chainDataIpc";
import { registerChainResyncHandlers } from "../ipc/chainResyncIpc";
import { registerMaintenanceHandlers } from "../ipc/maintenanceIpc";
import { registerClipboardHandlers } from "../ipc/clipboardIpc";
import { CHAIN_DATA_ROOT_KEY } from "../store/settingRules";
import { startSession } from "./session";
import { createWindow } from "./window";
import { syncLoginItemFromOs } from "./loginItem";
import { createAppStore } from "../store/appStore";
import { runNodeStartup } from "../geth/process/nodeStartup";
import {
  broadcastNodeModeChanges,
  startFullAtLaunch,
} from "../node/nodeModeWiring";
import { NODE_CHANNELS } from "../../bridge/ipc-channels";
import { getActiveProfile } from "../network/activeNetwork";
import { createBeaconClient } from "../beacon/beaconClient";
import {
  lightStartupSteps,
  startGateways,
  stopNodeOrphansAtStart,
} from "../network/lightSession";
import { makeRoutedBeaconFetch } from "../network/gatewayBeacon";
import { getGatewaySelector } from "../network/gatewayRpc";
import { registerGatewayHandlers } from "../ipc/gatewayIpc";
import { registerBeaconHandlers } from "../ipc/beaconIpc";
import { registerActivityHandlers } from "../ipc/activityIpc";
import { registerWindowHandlers } from "../ipc/windowIpc";
import { registerSettingsHandlers } from "../ipc/settingsIpc";
import { registerBootnodeHandlers } from "../ipc/bootnodeIpc";
import { registerWalletHandlers } from "../ipc/walletIpc";
import { registerAppHandlers } from "../ipc/appIpc";
import { registerNetworkHandlers } from "../ipc/networkIpc";
import {
  registerNodeControlHandlers,
  registerNodeStatusHandlers,
} from "../ipc/nodeIpc";
import { registerExplorerHandlers } from "../ipc/explorerIpc";
import { registerShellHandlers } from "../ipc/shellIpc";
import { registerTokenHandlers } from "../ipc/tokenIpc";
import { registerAnnouncementHandlers } from "../ipc/announcementIpc";
import { startUpdateNotices } from "../updateNotice/appUpdateNotices";
import { registerValidatorDepositHandlers } from "../ipc/validatorDepositIpc";
import { registerValidatorExitHandlers } from "../ipc/validatorExitIpc";
import { registerValidatorKeyHandlers } from "../ipc/validatorKeysIpc";
import { startHeldKeyWatch } from "../validatorKeys/appHeldKeyWatch";
import {
  isValidatorRunningNow,
  startValidatorRunState,
} from "./validatorRunState";
import { appDepositSession } from "../validatorDeposit/appDeposit";
import { appExit } from "../validatorExit/appExit";
import { appKeyVault } from "../validatorKeys/appKeyVault";
import {
  appSlashingExportDeps,
  readAppSlashingProtection,
} from "../validatorKeys/appSlashingExport";
import { moveOut } from "../validatorKeys/moveOut";
import { registerValidatorMoveOutHandlers } from "../ipc/validatorMoveOutIpc";
import { runningKeymanager } from "../node/appKeymanager";
import { isFullStackStarting } from "../node/fullStartupWiring";
import { applyContentSecurityPolicy } from "./contentSecurityPolicy";
import { startTokenScan, stopTokenScan } from "../tokens/tokenScanService";
import { registerQuitHandler, setQuitConfirmation } from "./appQuit";
import { createQuitConfirmation } from "./quitConfirmation";
import { getNodeMode, loadNodeMode, NodeMode } from "../network/nodeMode";
import { setupTray } from "./traySetup";
import { showGethStopWait } from "./gethStopNotice";
import { onEveryWindowClose } from "./windowClose";
import { applyStoredZoom } from "./windowZoom";
import { guardWindowShortcuts } from "./windowShortcuts";
import {
  queryIndexStatus,
  queryMinerDistribution,
  requestIndexRebuild,
} from "../explorerIndex/explorerIndexService";

const APP_USER_MODEL_ID = "com.cointmu.desktop";

// A second instance would spawn a second geth on the same datadir and fail on
// the database lock, so it quits and hands focus to the running instance.
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
}

app.on("second-instance", () => {
  const [win] = BrowserWindow.getAllWindows();
  if (!win) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
});

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return;
  if (process.platform === "win32") {
    // Unpackaged, Windows groups the taskbar entry under electron.exe.
    app.setAppUserModelId(
      app.isPackaged ? APP_USER_MODEL_ID : process.execPath,
    );
  }

  app.on("browser-window-created", (_, window) => {
    guardWindowShortcuts(window);
  });

  startSession();
  // Light mode: every call goes to chain-checked gateways (design 1.2, 1.5).
  const gateways = startGateways();
  registerGatewayHandlers(getGatewaySelector);

  registerNodeStatusHandlers();

  const store = await createAppStore();
  loadNodeMode(store);
  syncLoginItemFromOs(store);
  // Before anything resolves the datadir: orphan check, init, spawn.
  setDataRoot(storedDataRoot(store.get(CHAIN_DATA_ROOT_KEY)));

  registerDiagnosticsHandlers(store);
  registerSettingsHandlers(store);
  registerWalletHandlers(store);
  registerAppHandlers();
  registerCryptoHandlers();
  registerSystemHandlers();
  registerNetworkHandlers();
  registerNodeControlHandlers(store);
  broadcastNodeModeChanges();
  registerBootnodeHandlers(store);
  registerWindowHandlers();
  registerChainDataHandlers(store);
  registerChainResyncHandlers(store);
  registerMaintenanceHandlers();
  registerClipboardHandlers(store);
  registerExplorerHandlers({
    minerDistribution: queryMinerDistribution,
    status: queryIndexStatus,
    rebuild: requestIndexRebuild,
  });
  await registerTokenHandlers();
  const stopUpdateNotices = startUpdateNotices(
    registerAnnouncementHandlers(store),
  );
  registerActivityHandlers(getRpcPort);
  const vault = appKeyVault(store);
  const dropValidatorSecrets = registerValidatorKeyHandlers({
    vault,
    chainParams: () => getActiveProfile().chainParams,
    readSlashing: readAppSlashingProtection,
  });
  onEveryWindowClose(app, dropValidatorSecrets);
  registerValidatorMoveOutHandlers({
    vault,
    chainParams: () => getActiveProfile().chainParams,
    keymanager: runningKeymanager,
    isStarting: isFullStackStarting,
    slashingDeps: appSlashingExportDeps,
    moveOut,
  });
  const deposit = appDepositSession(vault, getRpcPort);
  registerValidatorDepositHandlers(deposit);
  onEveryWindowClose(app, deposit.cancel);
  const exit = appExit(vault, getRpcPort);
  registerValidatorExitHandlers(exit);
  onEveryWindowClose(app, exit.wallet.cancel);
  // Every profile: the client passes paths, the routed fetch adds the origin
  // of a gateway that passed the chain checks, or fails closed (#194).
  registerBeaconHandlers(
    createBeaconClient("", makeRoutedBeaconFetch(gateways.selector)),
  );

  await resolveGethPorts();

  loadNetworkId();

  registerRendererRpcHandler(getRpcPort);

  applyContentSecurityPolicy(session.defaultSession, app.isPackaged);
  const win = createWindow();
  applyStoredZoom(store, win);
  showGethStopWait(win);
  initUpdater(win, store);
  registerShellHandlers(setupTray(store, win));
  // Asks only in full mode, which can start later in this run (C1).
  setQuitConfirmation(
    createQuitConfirmation(store, win, getRpcPort, () =>
      isValidatorRunningNow(store),
    ),
  );

  const extSyncServer = startExtensionSyncServer(store, getRpcPort(), win);

  app.on("activate", function () {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });

  const stopHeldKeyWatch = startHeldKeyWatch(store);
  const stopValidatorRunState = startValidatorRunState(store);

  app.on("before-quit", () => {
    stopUpdateNotices();
    stopHeldKeyWatch();
    stopValidatorRunState();
    extSyncServer.close();
    stopTokenScan();
    gateways.stop();
  });

  // After the window and every handler: the orphan stop can wait minutes for
  // a 1.x geth still repairing, and the window shows that wait (#158).
  // Restarts, moves, resyncs and cache clears wait for this (nodeStartup.ts).
  try {
    // A failed full start runs light for this session, full stays stored (R19).
    await (getNodeMode() === NodeMode.FULL
      ? startFullAtLaunch(store)
      : runNodeStartup(
          lightStartupSteps({
            stopOrphan: () => stopNodeOrphansAtStart(store),
            firstRound: gateways.firstRound,
          }),
        ));
  } finally {
    if (!win.isDestroyed()) win.webContents.send(NODE_CHANNELS.STARTUP_DONE);
  }

  void startTokenScan(store);
});

registerQuitHandler();

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
