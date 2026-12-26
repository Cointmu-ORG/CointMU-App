import type {
  AccountCrossCheck,
  GatewayStatus,
  Announcement,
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
  DialogText,
  DetectedNfts,
  DetectedTokens,
  NftMedia,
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
import type { BeaconApi } from "../bridge/beacon";
import type { FullNodeProgress } from "../bridge/node-progress";
import type { UpdateNoticeApi } from "../bridge/update-notice";
import type { ValidatorDepositApi } from "../bridge/validator-deposit";
import type { ValidatorExitApi } from "../bridge/validator-exit";
import type { ValidatorKeysApi } from "../bridge/validator-keys";

interface UpdaterProgress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

interface UpdaterEventInfo {
  version: string;
}

interface UpdaterEvent {
  status:
    | "checking"
    | "available"
    | "not-available"
    | "downloading"
    | "downloaded"
    | "error";
  info?: UpdaterEventInfo;
  progress?: UpdaterProgress;
  error?: string;
  shouldAskToInstall?: boolean;
  /** available only: install by hand from the release page (macOS). */
  isManualInstall?: boolean;
}

interface CointmuAPI {
  getRpcPort: () => Promise<number>;
  rpc: {
    call: (method: string, params?: unknown[]) => Promise<JsonRpcEnvelope>;
  };
  getCpuUsage: () => Promise<number>;
  getNodeStatus: () => Promise<{
    running: boolean;
    port: number;
    sessionValid: boolean;
    networkId: string;
  }>;
  explorer: {
    /** Null when the block index could not start or a read failed. */
    getMinerDistribution: (
      range: MinerRange,
    ) => Promise<MinerDistributionResult | null>;
    getIndexStatus: () => Promise<ExplorerIndexStatus | null>;
    rebuildIndex: () => Promise<void>;
  };
  /** Custom asset logos: lowercase contract address → PNG/WebP data URL. The native CMU logo is fixed. */
  assetLogos: {
    getAll: () => Promise<AssetLogos>;
    /** Rejects unless the URL is a base64 PNG/WebP data URL within the size cap. */
    set: (key: string, dataUrl: string) => Promise<void>;
    reset: (key: string) => Promise<void>;
  };
  beacon: BeaconApi;
  announcements: {
    /** Verified announcements for this app and version, live now, not dismissed. */
    list: () => Promise<Announcement[]>;
    /** Ignored unless the id is a dismissible announcement in the feed. */
    dismiss: (id: string) => Promise<void>;
  };
  tokens: {
    /** ERC-20 tokens the account received (balance > 0) and the scan progress. */
    getDetected: (account: string) => Promise<DetectedTokens>;
    getDetectedNfts: (account: string) => Promise<DetectedNfts>;
    fetchNftMedia: (
      account: string,
      contract: string,
      tokenId: string,
    ) => Promise<NftMedia>;
    /** Fires after a scan step changed detections, balances or the head. @returns Unsubscribe. */
    onChanged: (callback: () => void) => () => void;
  };
  updateNotice: UpdateNoticeApi;
  validatorKeys: ValidatorKeysApi;
  validatorDeposit: ValidatorDepositApi;
  validatorExit: ValidatorExitApi;
  network: {
    getInsights: () => Promise<{
      isOnline: boolean;
      height: number;
      blockTime: number;
      transactions: number;
      activeAddresses: number;
      finalizedBlock: number | null;
      blocks: {
        number: number;
        hash: string;
        miner: string;
        timestamp: number;
        txCount: number;
      }[];
    }>;
    getGenesisConfig: () => Promise<{
      config?: { chainId?: number };
      alloc?: Record<string, { balance: string }>;
    } | null>;
  };
  settings: {
    get: (key: string) => Promise<any>;
    set: (key: string, value: any) => Promise<void>;
    getAll: () => Promise<any>;
  };
  saveKeystore: (
    keystoreJson: string,
    filename: string,
    dialogText: DialogText,
  ) => Promise<{
    success: boolean;
    path?: string;
    canceled?: boolean;
    error?: string;
  }>;
  clearAllData: () => Promise<{ success: boolean; error?: string }>;
  exportExtensionZip: (dialogText: DialogText) => Promise<boolean>;
  getDatadir: () => Promise<string>;
  getChainDbSize: () => Promise<number>;
  openDataFolder: () => Promise<string>;
  openKeystoreFile: (dialogText: DialogText) => Promise<{
    success: boolean;
    data?: string;
    canceled?: boolean;
    error?: string;
  }>;
  wallet: {
    encrypt: (secret: string, password: string) => Promise<string>;
    decrypt: (payload: string, password: string) => Promise<string>;
    verify: (payload: string, password: string) => Promise<boolean>;
    getActivity: (addresses: string[]) => Promise<WalletActivity[]>;
  };
  updater: {
    check: () => Promise<void>;
    download: () => Promise<void>;
    install: () => Promise<void>;
    /** Whether updates are installed by hand (macOS builds not notarized). */
    isManualInstall: () => Promise<boolean>;
    /** Opens the newer release's GitHub page (macOS notify-only updates). */
    openReleasePage: () => Promise<void>;
    onStateChange: (callback: (state: UpdaterEvent) => void) => () => void;
  };
  dapp: {
    onSiteConnected: (callback: (origin: string) => void) => () => void;
    revokeSite: (origin: string) => void;
  };
  pairing: {
    onRequest: (callback: () => void) => () => void;
    respond: (approved: boolean) => void;
  };
  chainData: {
    getInfo: () => Promise<ChainDataInfo>;
    pickTarget: (dialogText: DialogText) => Promise<ChainDataTarget | null>;
    move: (target: string) => Promise<ChainDataMoveResult>;
    deleteOld: () => Promise<void>;
    getResyncInfo: () => Promise<ChainResyncInfo>;
    resync: () => Promise<ChainResyncResult>;
    deleteBackup: () => Promise<void>;
    onProgress: (
      callback: (progress: ChainDataMoveProgress) => void,
    ) => () => void;
  };
  clipboard: {
    copySensitive: (text: string) => Promise<void>;
  };
  shell: {
    setText: (text: ShellText) => Promise<void>;
    getCapabilities: () => Promise<ShellCapabilities>;
  };
  window: {
    minimize: () => void;
    close: () => void;
  };
  /** The devnet session's gateway status; null on the local node. */
  gateway: {
    getStatus: () => Promise<GatewayStatus | null>;
    /** Probes every gateway now (the banner's Retry). */
    retry: () => Promise<GatewayStatus | null>;
    /** Nonce and balance on two gateways before a send; null on the local node. */
    crossCheckAccount: (address: string) => Promise<AccountCrossCheck | null>;
    /** Clears the mismatch banner. */
    dismissMismatch: () => Promise<void>;
    onStatus: (callback: (status: GatewayStatus) => void) => () => void;
  };
  node: {
    onRecovery: (callback: (event: NodeRecoveryEvent) => void) => () => void;
    getRecoveryState: () => Promise<NodeRecoveryEvent | null>;
    retry: () => Promise<void>;
    onPeerHint: (callback: (hint: NodePeerHint | null) => void) => () => void;
    getPeerHint: () => Promise<NodePeerHint | null>;
    onSyncStall: (callback: (step: SyncStallStep | null) => void) => () => void;
    getSyncStall: () => Promise<SyncStallStep | null>;
    /**
     * A quit, restart, update or the startup stop of a leftover geth waiting
     * for geth's startup repair; null once it is over.
     */
    onStopWait: (callback: (wait: NodeStopWait | null) => void) => () => void;
    getStopWait: () => Promise<NodeStopWait | null>;
    /** True while the launch-time node startup runs (stop a leftover geth, spawn). */
    isStarting: () => Promise<boolean>;
    onStartupDone: (callback: () => void) => () => void;
    /** Disk and RAM (R18) and the start refusal that keep full mode off. */
    getFullModeAvailability: () => Promise<FullModeAvailability>;
    /** Switches light ↔ full while the app runs (Task C1). */
    setMode: (request: {
      mode: NodeMode;
      isConfirmed?: boolean;
    }) => Promise<SwitchResult>;
    /** The mode main runs now, which may differ from appInfo's. */
    getMode: () => Promise<NodeMode>;
    /** Null in light mode, and in full mode after a failed start. */
    getFullNodeProgress: () => Promise<FullNodeProgress | null>;
    /** @returns Removes the listener. */
    onModeChanged: (callback: (mode: NodeMode) => void) => () => void;
  };
  maintenance: {
    clearCache: () => Promise<void>;
    getDagInfo: () => Promise<DagInfo>;
    deleteDag: () => Promise<void>;
    /** 1.x's <datadir>/geth; main resolves the path, the keystore stays. */
    getLegacyChainDataInfo: () => Promise<LegacyChainDataInfo>;
    deleteLegacyChainData: () => Promise<void>;
  };
  bootnode: {
    get: () => Promise<BootnodeState>;
    /** Validates the whole setting in main; a rejected one leaves the saved one in place. */
    set: (settings: BootnodeSettings) => Promise<BootnodeSaveResult>;
    reset: () => Promise<BootnodeState>;
    /** Probes one listed node, or every listed node when enode is omitted. */
    probe: (enode?: string) => Promise<BootnodeStatus[]>;
  };
  diagnostics: {
    openLogsFolder: () => Promise<void>;
    /** Copies sanitized recent logs to the clipboard; resolves to the length copied. */
    copyRecentLogs: () => Promise<number>;
    getTelemetryState: () => Promise<TelemetryState>;
    setTelemetryEnabled: (isEnabled: boolean) => Promise<TelemetryState>;
    acknowledgeNotice: () => Promise<TelemetryState>;
    listQueuedReports: () => Promise<QueuedReport[]>;
    clearQueuedReports: () => Promise<void>;
    exportBundle: (dialogText: DialogText) => Promise<boolean>;
  };
  extension: {
    unlink: () => void;
    onLinked: (callback: () => void) => () => void;
    onStatusChange: (callback: (status: boolean) => void) => () => void;
  };
}

declare global {
  interface Window {
    api: CointmuAPI;
    systemInfo?: {
      version: string;
      codename?: string;
      build: string;
      platform: string;
      /** process.platform: "win32", "darwin", "linux", ... */
      os: string;
      nodeVersion: string;
      getUptime: () => number;
      /** 19129 in a dev-only devnet session, else null. */
      devnetChainId: number | null;
      /** The active profile's chain id; the wallet signs with it only. */
      chainId: number;
      /** "light" hides the geth-only controls (design 1.5). */
      nodeMode: "light" | "full";
      /** A beacon gateway and pinned chain params exist: show Staking. */
      isStakingAvailable: boolean;
      /** Staking is shown and pools exist: show the Delegate controls. */
      isDelegationAvailable: boolean;
    };
  }
}
