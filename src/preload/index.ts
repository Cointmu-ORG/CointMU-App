import "@sentry/electron/preload";
import "electron-log/preload";
import { contextBridge, ipcRenderer } from "electron";
import {
  ANNOUNCEMENT_CHANNELS,
  BEACON_CHANNELS,
  ASSET_LOGO_CHANNELS,
  BOOTNODE_CHANNELS,
  CHAINDATA_CHANNELS,
  MAINTENANCE_CHANNELS,
  CLIPBOARD_CHANNELS,
  DIAGNOSTICS_CHANNELS,
  EXPLORER_CHANNELS,
  GATEWAY_CHANNELS,
  NODE_CHANNELS,
  RPC_CHANNELS,
  SHELL_CHANNELS,
  SYSTEM_CHANNELS,
  TOKEN_CHANNELS,
  UPDATE_NOTICE_CHANNELS,
  VALIDATOR_DEPOSIT_CHANNELS,
  VALIDATOR_EXIT_CHANNELS,
  VALIDATOR_KEY_CHANNELS,
  VALIDATOR_MOVE_CHANNELS,
  VALIDATOR_RUN_CHANNELS,
} from "../bridge/ipc-channels";
import type { BeaconApi } from "../bridge/beacon";
import type { FullNodeProgress } from "../bridge/node-progress";
import type { UpdateNotice, UpdateNoticeApi } from "../bridge/update-notice";
import type { ValidatorDepositApi } from "../bridge/validator-deposit";
import type { ValidatorExitApi } from "../bridge/validator-exit";
import type {
  ValidatorKeysApi,
  ValidatorRunState,
} from "../bridge/validator-keys";
import type {
  AccountCrossCheck,
  GatewayStatus,
  Announcement,
  AppInfo,
  AssetLogos,
  BootnodeSaveResult,
  BootnodeSettings,
  BootnodeState,
  BootnodeStatus,
  ChainDataInfo,
  ChainResyncInfo,
  ChainResyncResult,
  DagInfo,
  LegacyChainDataInfo,
  ChainDataMoveProgress,
  ChainDataMoveResult,
  ChainDataTarget,
  DetectedNfts,
  DetectedTokens,
  NftMedia,
  DialogText,
  ExplorerIndexStatus,
  JsonRpcEnvelope,
  MinerDistributionResult,
  MinerRange,
  NodePeerHint,
  SyncStallStep,
  NodeStopWait,
  FullModeAvailability,
  NodeMode,
  SwitchResult,
  NodeRecoveryEvent,
  QueuedReport,
  ShellCapabilities,
  ShellText,
  TelemetryState,
  WalletActivity,
} from "../bridge/types";

const updateNotice: UpdateNoticeApi = {
  list: () => ipcRenderer.invoke(UPDATE_NOTICE_CHANNELS.LIST),
  onChanged: (callback) => {
    const handler = (_: unknown, notices: readonly UpdateNotice[]): void =>
      callback(notices);
    ipcRenderer.on(UPDATE_NOTICE_CHANNELS.CHANGED, handler);
    return () =>
      ipcRenderer.removeListener(UPDATE_NOTICE_CHANNELS.CHANGED, handler);
  },
  openReleasePage: () =>
    ipcRenderer.invoke(UPDATE_NOTICE_CHANNELS.OPEN_RELEASE_PAGE),
};

const validatorKeys: ValidatorKeysApi = {
  getSummary: () => ipcRenderer.invoke(VALIDATOR_KEY_CHANNELS.GET_SUMMARY),
  beginCreate: () => ipcRenderer.invoke(VALIDATOR_KEY_CHANNELS.CREATE_BEGIN),
  confirmCreate: (answers) =>
    ipcRenderer.invoke(VALIDATOR_KEY_CHANNELS.CREATE_CONFIRM, answers),
  cancelCreate: () => ipcRenderer.invoke(VALIDATOR_KEY_CHANNELS.CREATE_CANCEL),
  pickKeystore: (dialogText) =>
    ipcRenderer.invoke(VALIDATOR_KEY_CHANNELS.IMPORT_PICK_KEYSTORE, dialogText),
  pickSlashingFile: (dialogText) =>
    ipcRenderer.invoke(VALIDATOR_KEY_CHANNELS.IMPORT_PICK_SLASHING, dialogText),
  importKey: (request) =>
    ipcRenderer.invoke(VALIDATOR_KEY_CHANNELS.IMPORT, request),
  cancelImport: () => ipcRenderer.invoke(VALIDATOR_KEY_CHANNELS.IMPORT_CANCEL),
  exportSlashing: (dialogText) =>
    ipcRenderer.invoke(VALIDATOR_KEY_CHANNELS.EXPORT_SLASHING, dialogText),
  getRunState: () => ipcRenderer.invoke(VALIDATOR_RUN_CHANNELS.GET_RUN_STATE),
  onRunState: (callback) => {
    const handler = (
      _: Electron.IpcRendererEvent,
      state: ValidatorRunState | null,
    ): void => callback(state);
    ipcRenderer.on(VALIDATOR_RUN_CHANNELS.RUN_STATE, handler);
    return () =>
      ipcRenderer.removeListener(VALIDATOR_RUN_CHANNELS.RUN_STATE, handler);
  },
  takeSleepMs: () => ipcRenderer.invoke(VALIDATOR_RUN_CHANNELS.TAKE_SLEEP_MS),
  onSleepReport: (callback) => {
    const handler = (): void => callback();
    ipcRenderer.on(VALIDATOR_RUN_CHANNELS.SLEEP_REPORT, handler);
    return () =>
      ipcRenderer.removeListener(VALIDATOR_RUN_CHANNELS.SLEEP_REPORT, handler);
  },
  confirmOtherStopped: () =>
    ipcRenderer.invoke(VALIDATOR_RUN_CHANNELS.CONFIRM_OTHER_STOPPED),
  moveOut: (request) =>
    ipcRenderer.invoke(VALIDATOR_MOVE_CHANNELS.MOVE_OUT, request),
};

const validatorDeposit: ValidatorDepositApi = {
  getState: () => ipcRenderer.invoke(VALIDATOR_DEPOSIT_CHANNELS.GET_STATE),
  prepare: (kind) =>
    ipcRenderer.invoke(VALIDATOR_DEPOSIT_CHANNELS.PREPARE, kind),
  submit: (signedTransaction) =>
    ipcRenderer.invoke(VALIDATOR_DEPOSIT_CHANNELS.SUBMIT, signedTransaction),
  cancel: () => ipcRenderer.invoke(VALIDATOR_DEPOSIT_CHANNELS.CANCEL),
};

const validatorExit: ValidatorExitApi = {
  submit: (index) => ipcRenderer.invoke(VALIDATOR_EXIT_CHANNELS.SUBMIT, index),
  prepareWallet: (index) =>
    ipcRenderer.invoke(VALIDATOR_EXIT_CHANNELS.WALLET_PREPARE, index),
  submitWallet: (signedTransaction) =>
    ipcRenderer.invoke(
      VALIDATOR_EXIT_CHANNELS.WALLET_SUBMIT,
      signedTransaction,
    ),
  cancelWallet: () => ipcRenderer.invoke(VALIDATOR_EXIT_CHANNELS.WALLET_CANCEL),
};

const appInfo: AppInfo = ipcRenderer.sendSync(SYSTEM_CHANNELS.GET_APP_INFO);
const MS_PER_SECOND = 1000;

let platformStr = "";
if (process.platform === "darwin") {
  platformStr = process.arch === "arm64" ? "Apple silicon" : "Intel Mac";
} else if (process.platform === "win32") {
  platformStr = `Windows ${process.arch}`;
} else {
  platformStr = `Linux ${process.arch}`;
}

const systemInfo = {
  version: appInfo.version,
  codename: appInfo.codename,
  build: appInfo.build,
  platform: platformStr,
  // Node's platform id; decides which OS-specific settings are shown.
  os: process.platform,
  nodeVersion: process.versions.node,
  // App uptime from the main process start. process.uptime() has a bogus base
  // in a sandboxed preload.
  getUptime: () => (Date.now() - appInfo.startedAtMs) / MS_PER_SECOND,
  // Set only in a dev-only devnet session; the renderer shows a marker.
  devnetChainId: appInfo.devnetChainId,
  // The active profile's chain id: the only one the wallet signs with (#188).
  chainId: appInfo.chainId,
  // "light" hides the geth-only controls (design 1.5).
  nodeMode: appInfo.nodeMode,
  // Beacon gateway and pinned chain params: Staking is shown (#194).
  isStakingAvailable: appInfo.isStakingAvailable,
  // Pools exist (devnet mock or a mainnet registry): Delegate is shown.
  isDelegationAvailable: appInfo.isDelegationAvailable,
};

const beacon: BeaconApi = {
  slotDurationMs: () => ipcRenderer.invoke(BEACON_CHANNELS.SLOT_DURATION_MS),
  chainSpec: () => ipcRenderer.invoke(BEACON_CHANNELS.CHAIN_SPEC),
  chainHead: () => ipcRenderer.invoke(BEACON_CHANNELS.CHAIN_HEAD),
  validators: (stateId, ids) =>
    ipcRenderer.invoke(BEACON_CHANNELS.VALIDATORS, stateId, ids),
  validatorBalances: (stateId, ids) =>
    ipcRenderer.invoke(BEACON_CHANNELS.VALIDATOR_BALANCES, stateId, ids),
  liveness: (epoch, indices) =>
    ipcRenderer.invoke(BEACON_CHANNELS.LIVENESS, epoch, indices),
  attestationRewards: (epoch, ids) =>
    ipcRenderer.invoke(BEACON_CHANNELS.ATTESTATION_REWARDS, epoch, ids),
  syncCommitteeRewards: (blockId, ids) =>
    ipcRenderer.invoke(BEACON_CHANNELS.SYNC_COMMITTEE_REWARDS, blockId, ids),
  attesterDuties: (epoch, indices) =>
    ipcRenderer.invoke(BEACON_CHANNELS.ATTESTER_DUTIES, epoch, indices),
  syncDuties: (epoch, indices) =>
    ipcRenderer.invoke(BEACON_CHANNELS.SYNC_DUTIES, epoch, indices),
  proposerDuties: (epoch) =>
    ipcRenderer.invoke(BEACON_CHANNELS.PROPOSER_DUTIES, epoch),
  activeValidatorCount: () =>
    ipcRenderer.invoke(BEACON_CHANNELS.ACTIVE_VALIDATOR_COUNT),
};

/**
 * Per-file download progress forwarded from the main-process auto-updater.
 */
interface UpdaterProgress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

/**
 * Structured update lifecycle event emitted on the 'updater:state' channel.
 * Only the fields relevant to the current status are populated.
 */
interface UpdaterEvent {
  status:
    | "checking"
    | "available"
    | "not-available"
    | "downloading"
    | "downloaded"
    | "error";
  info?: { version: string };
  progress?: UpdaterProgress;
  error?: string;
  shouldAskToInstall?: boolean;
  /** available only: install by hand from the release page (macOS). */
  isManualInstall?: boolean;
}

const api = {
  getRpcPort: (): Promise<number> => ipcRenderer.invoke("get-rpc-port"),
  rpc: {
    call: (method: string, params: unknown[] = []): Promise<JsonRpcEnvelope> =>
      ipcRenderer.invoke(RPC_CHANNELS.CALL, method, params),
  },
  getCpuUsage: (): Promise<number> => ipcRenderer.invoke("get-cpu-usage"),
  getNodeStatus: (): Promise<{
    running: boolean;
    port: number;
    sessionValid: boolean;
    networkId: string;
  }> => ipcRenderer.invoke("get-node-status"),
  explorer: {
    getMinerDistribution: (
      range: MinerRange,
    ): Promise<MinerDistributionResult | null> =>
      ipcRenderer.invoke(EXPLORER_CHANNELS.GET_MINER_DISTRIBUTION, range),
    getIndexStatus: (): Promise<ExplorerIndexStatus | null> =>
      ipcRenderer.invoke(EXPLORER_CHANNELS.GET_INDEX_STATUS),
    rebuildIndex: (): Promise<void> =>
      ipcRenderer.invoke(EXPLORER_CHANNELS.REBUILD_INDEX),
  },
  assetLogos: {
    getAll: (): Promise<AssetLogos> =>
      ipcRenderer.invoke(ASSET_LOGO_CHANNELS.GET_ALL),
    set: (key: string, dataUrl: string): Promise<void> =>
      ipcRenderer.invoke(ASSET_LOGO_CHANNELS.SET, key, dataUrl),
    reset: (key: string): Promise<void> =>
      ipcRenderer.invoke(ASSET_LOGO_CHANNELS.RESET, key),
  },
  tokens: {
    getDetected: (account: string): Promise<DetectedTokens> =>
      ipcRenderer.invoke(TOKEN_CHANNELS.GET_DETECTED, account),
    getDetectedNfts: (account: string): Promise<DetectedNfts> =>
      ipcRenderer.invoke(TOKEN_CHANNELS.GET_DETECTED_NFTS, account),
    fetchNftMedia: (
      account: string,
      contract: string,
      tokenId: string,
    ): Promise<NftMedia> =>
      ipcRenderer.invoke(
        TOKEN_CHANNELS.FETCH_NFT_MEDIA,
        account,
        contract,
        tokenId,
      ),
    onChanged: (callback: () => void): (() => void) => {
      const handler = (): void => callback();
      ipcRenderer.on(TOKEN_CHANNELS.CHANGED, handler);
      return () => ipcRenderer.removeListener(TOKEN_CHANNELS.CHANGED, handler);
    },
  },
  beacon,
  announcements: {
    list: (): Promise<Announcement[]> =>
      ipcRenderer.invoke(ANNOUNCEMENT_CHANNELS.LIST),
    dismiss: (id: string): Promise<void> =>
      ipcRenderer.invoke(ANNOUNCEMENT_CHANNELS.DISMISS, id),
  },
  updateNotice,
  validatorKeys,
  validatorDeposit,
  validatorExit,
  network: {
    getInsights: () => ipcRenderer.invoke("network:getInsights"),
    getGenesisConfig: () => ipcRenderer.invoke("network:getGenesisConfig"),
  },
  settings: {
    get: (key: string) => ipcRenderer.invoke("settings:get", key),
    set: (key: string, value: any) =>
      ipcRenderer.invoke("settings:set", key, value),
    getAll: () => ipcRenderer.invoke("settings:getAll"),
  },
  saveKeystore: (
    keystoreJson: string,
    filename: string,
    dialogText: DialogText,
  ): Promise<{
    success: boolean;
    path?: string;
    canceled?: boolean;
    error?: string;
  }> =>
    ipcRenderer.invoke(
      "dialog:saveKeystore",
      keystoreJson,
      filename,
      dialogText,
    ),
  clearAllData: (): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke("wallet:clearAllData"),
  exportExtensionZip: (dialogText: DialogText): Promise<boolean> =>
    ipcRenderer.invoke("export-extension-zip", dialogText),
  getDatadir: (): Promise<string> => ipcRenderer.invoke("app:getDatadir"),
  getChainDbSize: (): Promise<number> =>
    ipcRenderer.invoke("app:getChainDbSize"),
  openDataFolder: (): Promise<string> =>
    ipcRenderer.invoke("app:openDataFolder"),
  openKeystoreFile: (
    dialogText: DialogText,
  ): Promise<{
    success: boolean;
    data?: string;
    canceled?: boolean;
    error?: string;
  }> => ipcRenderer.invoke("app:openKeystore", dialogText),
  wallet: {
    encrypt: (secret: string, password: string): Promise<string> =>
      ipcRenderer.invoke("wallet:encrypt", secret, password),
    decrypt: (payload: string, password: string): Promise<string> =>
      ipcRenderer.invoke("wallet:decrypt", payload, password),
    verify: (payload: string, password: string): Promise<boolean> =>
      ipcRenderer.invoke("wallet:verify", payload, password),
    getActivity: (addresses: string[]): Promise<WalletActivity[]> =>
      ipcRenderer.invoke("wallet:getActivity", addresses),
  },
  updater: {
    check: (): Promise<void> => ipcRenderer.invoke("updater:check"),
    download: (): Promise<void> => ipcRenderer.invoke("updater:download"),
    install: (): Promise<void> => ipcRenderer.invoke("updater:install"),
    isManualInstall: (): Promise<boolean> =>
      ipcRenderer.invoke("updater:isManualInstall"),
    // The main process picks the page; the renderer passes no URL.
    openReleasePage: (): Promise<void> =>
      ipcRenderer.invoke("updater:openReleasePage"),
    onStateChange: (callback: (state: UpdaterEvent) => void) => {
      const handler = (_: any, state: UpdaterEvent): void => {
        callback(state);
      };
      ipcRenderer.on("updater:state", handler);
      return () => ipcRenderer.removeListener("updater:state", handler);
    },
  },
  dapp: {
    onSiteConnected: (callback: (origin: string) => void) => {
      const handler = (_: any, origin: string): void => {
        callback(origin);
      };
      ipcRenderer.on("dapp:siteConnected", handler);
      return () => ipcRenderer.removeListener("dapp:siteConnected", handler);
    },
    revokeSite: (origin: string) => {
      ipcRenderer.send("dapp:revokeSite", origin);
    },
  },
  pairing: {
    onRequest: (callback: () => void) => {
      const handler = (): void => callback();
      ipcRenderer.on("pairing:request", handler);
      return () => ipcRenderer.removeListener("pairing:request", handler);
    },
    respond: (approved: boolean) =>
      ipcRenderer.send("pairing:respond", approved),
  },
  chainData: {
    getInfo: (): Promise<ChainDataInfo> =>
      ipcRenderer.invoke(CHAINDATA_CHANNELS.GET_INFO),
    pickTarget: (dialogText: DialogText): Promise<ChainDataTarget | null> =>
      ipcRenderer.invoke(CHAINDATA_CHANNELS.PICK_TARGET, dialogText),
    move: (target: string): Promise<ChainDataMoveResult> =>
      ipcRenderer.invoke(CHAINDATA_CHANNELS.MOVE, target),
    deleteOld: (): Promise<void> =>
      ipcRenderer.invoke(CHAINDATA_CHANNELS.DELETE_OLD),
    getResyncInfo: (): Promise<ChainResyncInfo> =>
      ipcRenderer.invoke(CHAINDATA_CHANNELS.GET_RESYNC_INFO),
    resync: (): Promise<ChainResyncResult> =>
      ipcRenderer.invoke(CHAINDATA_CHANNELS.RESYNC),
    deleteBackup: (): Promise<void> =>
      ipcRenderer.invoke(CHAINDATA_CHANNELS.DELETE_BACKUP),
    onProgress: (callback: (progress: ChainDataMoveProgress) => void) => {
      const handler = (_: unknown, progress: ChainDataMoveProgress): void =>
        callback(progress);
      ipcRenderer.on(CHAINDATA_CHANNELS.PROGRESS, handler);
      return () =>
        ipcRenderer.removeListener(CHAINDATA_CHANNELS.PROGRESS, handler);
    },
  },
  clipboard: {
    copySensitive: (text: string): Promise<void> =>
      ipcRenderer.invoke(CLIPBOARD_CHANNELS.COPY_SENSITIVE, text),
  },
  shell: {
    setText: (text: ShellText): Promise<void> =>
      ipcRenderer.invoke(SHELL_CHANNELS.SET_TEXT, text),
    getCapabilities: (): Promise<ShellCapabilities> =>
      ipcRenderer.invoke(SHELL_CHANNELS.GET_CAPABILITIES),
  },
  window: {
    minimize: (): void => ipcRenderer.send("window-minimize"),
    close: (): void => ipcRenderer.send("window-close"),
  },
  gateway: {
    getStatus: (): Promise<GatewayStatus | null> =>
      ipcRenderer.invoke(GATEWAY_CHANNELS.GET_STATUS),
    retry: (): Promise<GatewayStatus | null> =>
      ipcRenderer.invoke(GATEWAY_CHANNELS.RETRY),
    crossCheckAccount: (address: string): Promise<AccountCrossCheck | null> =>
      ipcRenderer.invoke(GATEWAY_CHANNELS.CROSS_CHECK_ACCOUNT, address),
    dismissMismatch: (): Promise<void> =>
      ipcRenderer.invoke(GATEWAY_CHANNELS.DISMISS_MISMATCH),
    onStatus: (callback: (status: GatewayStatus) => void) => {
      const handler = (_: unknown, status: GatewayStatus): void =>
        callback(status);
      ipcRenderer.on(GATEWAY_CHANNELS.STATUS, handler);
      return () => ipcRenderer.removeListener(GATEWAY_CHANNELS.STATUS, handler);
    },
  },
  node: {
    onRecovery: (callback: (event: NodeRecoveryEvent) => void) => {
      const handler = (_: any, event: NodeRecoveryEvent): void =>
        callback(event);
      ipcRenderer.on(NODE_CHANNELS.RECOVERY, handler);
      return () => ipcRenderer.removeListener(NODE_CHANNELS.RECOVERY, handler);
    },
    getRecoveryState: (): Promise<NodeRecoveryEvent | null> =>
      ipcRenderer.invoke(NODE_CHANNELS.GET_RECOVERY_STATE),
    retry: (): Promise<void> => ipcRenderer.invoke(NODE_CHANNELS.RETRY),
    onPeerHint: (callback: (hint: NodePeerHint | null) => void) => {
      const handler = (_: unknown, hint: NodePeerHint | null): void =>
        callback(hint);
      ipcRenderer.on(NODE_CHANNELS.PEER_HINT, handler);
      return () => ipcRenderer.removeListener(NODE_CHANNELS.PEER_HINT, handler);
    },
    getPeerHint: (): Promise<NodePeerHint | null> =>
      ipcRenderer.invoke(NODE_CHANNELS.GET_PEER_HINT),
    onSyncStall: (callback: (step: SyncStallStep | null) => void) => {
      const handler = (_: unknown, step: SyncStallStep | null): void =>
        callback(step);
      ipcRenderer.on(NODE_CHANNELS.SYNC_STALL, handler);
      return () =>
        ipcRenderer.removeListener(NODE_CHANNELS.SYNC_STALL, handler);
    },
    getSyncStall: (): Promise<SyncStallStep | null> =>
      ipcRenderer.invoke(NODE_CHANNELS.GET_SYNC_STALL),
    onStopWait: (callback: (wait: NodeStopWait | null) => void) => {
      const handler = (_: unknown, wait: NodeStopWait | null): void =>
        callback(wait);
      ipcRenderer.on(NODE_CHANNELS.STOP_WAIT, handler);
      return () => ipcRenderer.removeListener(NODE_CHANNELS.STOP_WAIT, handler);
    },
    getStopWait: (): Promise<NodeStopWait | null> =>
      ipcRenderer.invoke(NODE_CHANNELS.GET_STOP_WAIT),
    isStarting: (): Promise<boolean> =>
      ipcRenderer.invoke(NODE_CHANNELS.IS_STARTING),
    getFullModeAvailability: (): Promise<FullModeAvailability> =>
      ipcRenderer.invoke(NODE_CHANNELS.GET_FULL_MODE_AVAILABILITY),
    setMode: (request: {
      mode: NodeMode;
      isConfirmed?: boolean;
    }): Promise<SwitchResult> =>
      ipcRenderer.invoke(NODE_CHANNELS.SET_MODE, request),
    getMode: (): Promise<NodeMode> =>
      ipcRenderer.invoke(NODE_CHANNELS.GET_MODE),
    getFullNodeProgress: (): Promise<FullNodeProgress | null> =>
      ipcRenderer.invoke(NODE_CHANNELS.GET_FULL_PROGRESS),
    onModeChanged: (callback: (mode: NodeMode) => void) => {
      const handler = (_: unknown, mode: NodeMode): void => callback(mode);
      ipcRenderer.on(NODE_CHANNELS.MODE_CHANGED, handler);
      return () =>
        ipcRenderer.removeListener(NODE_CHANNELS.MODE_CHANGED, handler);
    },
    onStartupDone: (callback: () => void) => {
      const handler = (): void => callback();
      ipcRenderer.on(NODE_CHANNELS.STARTUP_DONE, handler);
      return () =>
        ipcRenderer.removeListener(NODE_CHANNELS.STARTUP_DONE, handler);
    },
  },
  maintenance: {
    clearCache: (): Promise<void> =>
      ipcRenderer.invoke(MAINTENANCE_CHANNELS.CLEAR_CACHE),
    getDagInfo: (): Promise<DagInfo> =>
      ipcRenderer.invoke(MAINTENANCE_CHANNELS.GET_DAG_INFO),
    deleteDag: (): Promise<void> =>
      ipcRenderer.invoke(MAINTENANCE_CHANNELS.DELETE_DAG),
    getLegacyChainDataInfo: (): Promise<LegacyChainDataInfo> =>
      ipcRenderer.invoke(MAINTENANCE_CHANNELS.GET_LEGACY_CHAIN_DATA_INFO),
    deleteLegacyChainData: (): Promise<void> =>
      ipcRenderer.invoke(MAINTENANCE_CHANNELS.DELETE_LEGACY_CHAIN_DATA),
  },
  bootnode: {
    get: (): Promise<BootnodeState> =>
      ipcRenderer.invoke(BOOTNODE_CHANNELS.GET),
    set: (settings: BootnodeSettings): Promise<BootnodeSaveResult> =>
      ipcRenderer.invoke(BOOTNODE_CHANNELS.SET, settings),
    reset: (): Promise<BootnodeState> =>
      ipcRenderer.invoke(BOOTNODE_CHANNELS.RESET),
    probe: (enode?: string): Promise<BootnodeStatus[]> =>
      ipcRenderer.invoke(BOOTNODE_CHANNELS.PROBE, enode),
  },
  diagnostics: {
    openLogsFolder: (): Promise<void> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.OPEN_LOGS_FOLDER),
    copyRecentLogs: (): Promise<number> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.COPY_RECENT_LOGS),
    getTelemetryState: (): Promise<TelemetryState> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.GET_TELEMETRY_STATE),
    setTelemetryEnabled: (isEnabled: boolean): Promise<TelemetryState> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.SET_TELEMETRY_ENABLED, isEnabled),
    acknowledgeNotice: (): Promise<TelemetryState> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.ACKNOWLEDGE_NOTICE),
    listQueuedReports: (): Promise<QueuedReport[]> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.LIST_QUEUED_REPORTS),
    clearQueuedReports: (): Promise<void> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.CLEAR_QUEUED_REPORTS),
    exportBundle: (dialogText: DialogText): Promise<boolean> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.EXPORT_BUNDLE, dialogText),
  },
  extension: {
    unlink: () => {
      ipcRenderer.send("extension:unlink");
    },
    onLinked: (callback: () => void) => {
      const handler = (): void => callback();
      ipcRenderer.on("extension:linked", handler);
      return () => ipcRenderer.removeListener("extension:linked", handler);
    },
    onStatusChange: (callback: (status: boolean) => void) => {
      const handler = (_: any, status: boolean): void => callback(status);
      ipcRenderer.on("dapp:extensionStatus", handler);
      return () => ipcRenderer.removeListener("dapp:extensionStatus", handler);
    },
  },
};

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld("api", api);
    contextBridge.exposeInMainWorld("systemInfo", systemInfo);
  } catch {
    console.error("Failed to expose context bridge APIs");
  }
} else {
  // @ts-ignore
  window.api = api;
  // @ts-ignore
  window.systemInfo = systemInfo;
}
