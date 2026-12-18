import type {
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
  ChainDataMoveProgress,
  ChainDataMoveResult,
  ChainDataTarget,
  DialogText,
  DetectedNfts,
  DetectedTokens,
  NftMedia,
  ExplorerIndexStatus,
  JsonRpcEnvelope,
  ServerReachability,
  MinerDistributionResult,
  MinerRange,
  MiningAutoStartState,
  NodePeerHint,
  SyncStallStep,
  NodeStopWait,
  NodeRecoveryEvent,
  QueuedReport,
  ShellCapabilities,
  ShellText,
  TelemetryState,
  WalletActivity,
} from "../bridge/types";
import type { PosSchedule } from "../bridge/pos-schedule";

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
  servers: {
    getReachability: () => Promise<ServerReachability>;
    onReachability: (
      callback: (state: ServerReachability) => void,
    ) => () => void;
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
  announcements: {
    /** Verified announcements for this app and version, live now, not dismissed. */
    list: () => Promise<Announcement[]>;
    /** Whether the signed feed has answered since start; false when the build has none. */
    hasFeed: () => Promise<boolean>;
    /** Ignored unless the id is a dismissible announcement in the feed. */
    dismiss: (id: string) => Promise<void>;
    /** The effective PoW to PoS schedule main computed (build default or verified override). */
    getPosSchedule: () => Promise<PosSchedule>;
    /** Calls back with the new schedule when a verified feed changes it; returns the unsubscribe. */
    onPosScheduleChanged: (
      callback: (schedule: PosSchedule) => void,
    ) => () => void;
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
  network: {
    getInsights: () => Promise<{
      isOnline: boolean;
      height: number;
      blockTime: number;
      transactions: number;
      activeAddresses: number;
      difficulty: number;
      blocks: {
        number: number;
        hash: string;
        miner: string;
        timestamp: number;
        txCount: number;
      }[];
      coinbase: string;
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
  mining: {
    toggle: (enabled: boolean) => Promise<void>;
    setThreads: (cores: number) => Promise<void>;
    setPoolAddress: (address: string) => Promise<void>;
    getStats: () => Promise<{
      isMining: boolean;
      hashrate: number;
      difficulty: number;
      blockNumber: number;
    }>;
    getPowerStatus: () => Promise<string>;
    getAutoStart: () => Promise<MiningAutoStartState>;
    cancelAutoStart: () => Promise<void>;
    onAutoStartChanged: (
      callback: (state: MiningAutoStartState) => void,
    ) => () => void;
    onDagProgress: (callback: (progress: number) => void) => () => void;
    onMiningStatusChanged: (callback: (status: string) => void) => () => void;
    onMiningLog: (
      callback: (log: {
        id: string;
        timestamp: string;
        level: "INFO" | "OK" | "WARN" | "ERROR";
        message: string;
      }) => void,
    ) => () => void;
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
  };
  maintenance: {
    clearCache: () => Promise<void>;
    getDagInfo: () => Promise<DagInfo>;
    deleteDag: () => Promise<void>;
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
    };
  }
}
