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
import {
  loadNetworkId,
  resolveDataDir,
  resolveDataRoot,
  setDataRoot,
} from "../geth/process/networkConfig";
import { storedDataRoot } from "../geth/process/chainDataMove";
import { watchGethPriority } from "../geth/process/gethPrioritySetup";
import { restartNodeByUser } from "../geth/process/nodeRestart";
import { registerChainDataHandlers } from "../ipc/chainDataIpc";
import { registerChainResyncHandlers } from "../ipc/chainResyncIpc";
import { registerMaintenanceHandlers } from "../ipc/maintenanceIpc";
import { registerClipboardHandlers } from "../ipc/clipboardIpc";
import { CHAIN_DATA_ROOT_KEY } from "../store/settingRules";
import { startSession } from "./session";
import { createWindow } from "./window";
import { syncLoginItemFromOs } from "./loginItem";
import { createAppStore } from "../store/appStore";
import { prepareGethIpcEndpoint } from "../geth/process/ipcEndpointLifecycle";
import { runNodeStartup } from "../geth/process/nodeStartup";
import { NODE_CHANNELS } from "../../bridge/ipc-channels";
import {
  attachNodeRecovery,
  spawnGethProcess,
} from "../geth/process/gethProcess";
import {
  initGethIfNeeded,
  resolveGethBinaryPath,
} from "../geth/process/gethInit";
import { supervisorFor } from "../geth/process/gethSupervisor";
import {
  GETH_GRACEFUL_TIMEOUT_MS,
  stopOrphanedGeth,
} from "../geth/process/orphanedGeth";
import { createNodeRecovery } from "../geth/recovery/nodeRecovery";
import { MiningController } from "../mining/miningController";
import { registerMiningOffHandlers } from "../mining/miningOffHandlers";
import { getDevnetConfig } from "../devnet/devnetConfig";
import { createBeaconClient } from "../devnet/beaconClient";
import {
  confirmDevnetChainOrExit,
  DEVNET_STARTUP_STEPS,
} from "../devnet/devnetSession";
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
import { applyContentSecurityPolicy } from "./contentSecurityPolicy";
import { startTokenScan, stopTokenScan } from "../tokens/tokenScanService";
import { registerQuitHandler, setQuitConfirmation } from "./appQuit";
import { createQuitConfirmation } from "./quitConfirmation";
import { setupTray } from "./traySetup";
import { showGethStopWait } from "./gethStopNotice";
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
  const devnet = getDevnetConfig();
  if (devnet !== null && !(await confirmDevnetChainOrExit())) return;

  registerNodeStatusHandlers();

  const store = await createAppStore();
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
  registerAnnouncementHandlers(store);
  registerActivityHandlers(getRpcPort);
  if (devnet !== null) {
    registerBeaconHandlers(createBeaconClient(devnet.beaconUrl));
  }

  await resolveGethPorts();

  loadNetworkId();

  attachNodeRecovery(createNodeRecovery(store));

  // Devnet mode runs no miner: the chain is PoS and the node is remote.
  const miningController =
    devnet === null ? new MiningController(getRpcPort(), store) : null;
  if (miningController === null) registerMiningOffHandlers();
  registerRendererRpcHandler(getRpcPort);

  applyContentSecurityPolicy(session.defaultSession, app.isPackaged);
  const win = createWindow();
  applyStoredZoom(store, win);
  showGethStopWait(win);
  initUpdater(win, store);
  miningController?.setWindow(win);
  registerShellHandlers(
    miningController === null
      ? Promise.resolve(false)
      : setupTray(store, win, miningController),
  );
  setQuitConfirmation(createQuitConfirmation(store, win, getRpcPort));

  const extSyncServer = startExtensionSyncServer(store, getRpcPort(), win);

  app.on("activate", function () {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });

  app.on("before-quit", () => {
    extSyncServer.close();
    stopTokenScan();
  });

  // After the window and every handler: the orphan stop can wait minutes for
  // a geth still repairing, and the window shows that wait (#158). Restarts,
  // moves, resyncs and cache clears wait for this (nodeStartup.ts).
  try {
    await runNodeStartup(
      devnet !== null
        ? DEVNET_STARTUP_STEPS
        : {
            stopOrphan: () =>
              stopOrphanedGeth(
                resolveDataRoot(),
                GETH_GRACEFUL_TIMEOUT_MS,
                supervisorFor(resolveGethBinaryPath()),
              ),
            initGenesis: () => initGethIfNeeded(resolveDataDir()),
            prepareIpc: () => prepareGethIpcEndpoint(store),
            spawn: async () => {
              watchGethPriority(store, () => restartNodeByUser(store));
              await spawnGethProcess(store);
            },
          },
    );
  } finally {
    if (!win.isDestroyed()) win.webContents.send(NODE_CHANNELS.STARTUP_DONE);
    // Only now: before the spawn its node polls would fail and log for minutes.
    miningController?.beginAutoStart();
  }

  void startTokenScan(store);
});

registerQuitHandler();

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
