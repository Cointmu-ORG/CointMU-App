// Must stay the first import: see bootstrap.ts for why the evaluation order matters.
import "./bootstrap";
import { app, BrowserWindow, session } from "electron";
import { registerCryptoHandlers } from "../wallet/crypto";
import { registerSystemHandlers } from "./system";
import { initUpdater } from "./updater";
import { registerRendererRpcHandler } from "../ipc/rendererRpc";
import { startExtensionSyncServer } from "../extension/extensionSyncServer";
import { registerDiagnosticsHandlers } from "../diagnostics/diagnosticsIpc";
import { getRpcPort } from "../geth/process/ports";
import { loadNetworkId, setDataRoot } from "../geth/process/networkConfig";
import { storedDataRoot } from "../geth/process/chainDataMove";
import { registerClipboardHandlers } from "../ipc/clipboardIpc";
import { CHAIN_DATA_ROOT_KEY } from "../store/settingRules";
import { startSession } from "./session";
import { createWindow } from "./window";
import { syncLoginItemFromOs } from "./loginItem";
import { createAppStore } from "../store/appStore";
import { registerWindowHandlers } from "../ipc/windowIpc";
import { registerSettingsHandlers } from "../ipc/settingsIpc";
import { registerWalletHandlers } from "../ipc/walletIpc";
import { registerAppHandlers } from "../ipc/appIpc";
import { registerNetworkHandlers } from "../ipc/networkIpc";
import { registerNodeStatusHandlers } from "../ipc/nodeIpc";
import { registerExplorerHandlers } from "../ipc/explorerIpc";
import { registerActivityHandlers } from "../ipc/activityIpc";
import { registerServerHandlers } from "../ipc/serverIpc";
import { registerShellHandlers } from "../ipc/shellIpc";
import { registerTokenHandlers } from "../ipc/tokenIpc";
import { registerAnnouncementHandlers } from "../ipc/announcementIpc";
import { applyContentSecurityPolicy } from "./contentSecurityPolicy";
import { startTokenScan, stopTokenScan } from "../tokens/tokenScanService";
import { registerQuitHandler } from "./appQuit";
import { setupTray } from "./traySetup";
import { applyStoredZoom } from "./windowZoom";
import { guardWindowShortcuts } from "./windowShortcuts";
import {
  queryIndexStatus,
  queryMinerDistribution,
  requestIndexRebuild,
  startExplorerIndex,
} from "../explorerIndex/explorerIndexService";

const APP_USER_MODEL_ID = "com.cointmu.desktop";

// A second instance would share the settings store and the extension bridge
// port, so it quits and hands focus to the running instance.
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

// 1.11 reads balances, history and blocks from the CointMU servers: it never
// starts, mines with or repairs the local node, and leaves its chain data as
// it is. Node control, chain data and resync handlers are not registered.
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

  registerNodeStatusHandlers();

  const store = await createAppStore();
  syncLoginItemFromOs(store);
  setDataRoot(storedDataRoot(store.get(CHAIN_DATA_ROOT_KEY)));

  registerDiagnosticsHandlers(store);
  registerSettingsHandlers(store);
  registerWalletHandlers(store);
  registerAppHandlers();
  registerCryptoHandlers();
  registerSystemHandlers();
  registerNetworkHandlers();
  registerWindowHandlers();
  registerClipboardHandlers(store);
  registerExplorerHandlers({
    minerDistribution: queryMinerDistribution,
    status: queryIndexStatus,
    rebuild: requestIndexRebuild,
  });
  await registerTokenHandlers();
  registerActivityHandlers();
  registerAnnouncementHandlers(store);

  loadNetworkId();

  registerRendererRpcHandler(getRpcPort);

  applyContentSecurityPolicy(session.defaultSession, app.isPackaged);
  const win = createWindow();
  registerServerHandlers(win);
  applyStoredZoom(store, win);
  initUpdater(win, store);
  registerShellHandlers(setupTray(store, win));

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

  startExplorerIndex();
  void startTokenScan(store);
});

registerQuitHandler();

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
