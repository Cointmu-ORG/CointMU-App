export const NodeRecoveryStage = {
  RETRYING: "retrying",
  VERIFYING: "verifying",
  QUARANTINED: "quarantined",
  RESYNCING: "resyncing",
  RECOVERED: "recovered",
  BLOCKED: "blocked",
  FAILED: "failed",
  RESUMED: "resumed",
} as const;

export type NodeRecoveryStage =
  (typeof NodeRecoveryStage)[keyof typeof NodeRecoveryStage];

export const NodeBlockReason = {
  ACCESS_DENIED: "ACCESS_DENIED",
  PORT_RESERVED: "PORT_RESERVED",
  PORT_IN_USE: "PORT_IN_USE",
  DB_LOCKED: "DB_LOCKED",
  /** No bootnode in the build or the settings: geth was not started. */
  NO_BOOTNODES: "NO_BOOTNODES",
  /** Full mode: no Nimbus boot ENR in the profile or the build. */
  NO_BOOTSTRAP_ENRS: "NO_BOOTSTRAP_ENRS",
  /** Full mode on a profile whose chain config is still a placeholder. */
  CHAIN_CONFIG_PENDING: "CHAIN_CONFIG_PENDING",
  /** Nimbus exited too often in a short time; full mode is paused. */
  NIMBUS_CRASHED: "NIMBUS_CRASHED",
  /** Full mode: a start step failed; what started was stopped again. */
  FULL_START_FAILED: "FULL_START_FAILED",
  /** Full mode, empty database: fewer than two gateways gave a checkpoint. */
  OFF_CAMPUS_NO_GATEWAY: "OFF_CAMPUS_NO_GATEWAY",
  /** Full mode, empty database: two gateways gave different checkpoints. */
  CHECKPOINT_MISMATCH: "CHECKPOINT_MISMATCH",
  /** Full mode: the network schedules a fork a pinned client cannot run. */
  FORK_UNSUPPORTED: "FORK_UNSUPPORTED",
} as const;

export type NodeBlockReason =
  (typeof NodeBlockReason)[keyof typeof NodeBlockReason];

/** The first fork behind FORK_UNSUPPORTED; epoch and time null when unreadable. */
export interface UnsupportedForkInfo {
  readonly name: string;
  readonly epoch: number | null;
  /** Activation, Unix ms. */
  readonly atMs: number | null;
}

export type ResourceShortfall = "disk" | "ram";

/** Payload of NODE_CHANNELS.GET_FULL_MODE_AVAILABILITY (R18). */
export interface ResourceCheck {
  readonly isEnough: boolean;
  readonly freeDiskBytes: number;
  readonly totalRamBytes: number;
  readonly shortfall: readonly ResourceShortfall[];
}

/** Why full mode would not start now, with the fork for FORK_UNSUPPORTED. */
export interface FullModeRefusal {
  readonly reason: NodeBlockReason;
  readonly fork?: UnsupportedForkInfo;
}

/** Payload of NODE_CHANNELS.GET_FULL_MODE_AVAILABILITY (R18, Task C3). */
export interface FullModeAvailability {
  readonly resources: ResourceCheck;
  /** The preflight, fork and checkpoint refusal; null when none applies. */
  readonly refusal: FullModeRefusal | null;
}

/** Why a mode switch did not happen, beside the start refusals. */
export const SwitchRefusal = {
  /** Full to light while a validator runs: the user must confirm. */
  NEEDS_CONFIRMATION: "NEEDS_CONFIRMATION",
  DOWNLOAD_DECLINED: "DOWNLOAD_DECLINED",
  /** Free disk or total RAM below the R18 minimums. */
  LOW_RESOURCES: "LOW_RESOURCES",
} as const;

export type SwitchRefusal = (typeof SwitchRefusal)[keyof typeof SwitchRefusal];

/** Payload of NODE_CHANNELS.SET_MODE (Task C1). */
export type SwitchResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: NodeBlockReason | SwitchRefusal;
      readonly fork?: UnsupportedForkInfo;
    };

/**
 * Payload of NODE_CHANNELS.RECOVERY. Carries codes only; the renderer maps
 * them to localized strings.
 */
export interface NodeRecoveryEvent {
  readonly stage: NodeRecoveryStage;
  readonly attempt?: number;
  readonly maxAttempts?: number;
  readonly reason?: NodeBlockReason;
  /** The port geth failed to bind, for PORT_RESERVED. */
  readonly port?: number;
  /** The fork full mode cannot run, for FORK_UNSUPPORTED. */
  readonly fork?: UnsupportedForkInfo;
  readonly backupName?: string;
  readonly needsAttention?: boolean;
  /** FAILED only: the classifier kind of the last Fatal/CRIT or corruption line. */
  readonly failureKind?: string;
  /** FAILED only: that geth line, sanitized and truncated in main. */
  readonly failureLine?: string;
}

export interface JsonRpcErrorObject {
  readonly code: number;
  readonly message: string;
  readonly data?: unknown;
}

/**
 * Outcome of one node JSON-RPC call relayed by the main process: the raw
 * result, or the node's error object so callers keep the real error message.
 */
export type JsonRpcEnvelope =
  { readonly result: unknown } | { readonly error: JsonRpcErrorObject };

/** Light: gateways only, no local node. Full: local geth and Nimbus (design 2). */
export const NodeMode = { LIGHT: "light", FULL: "full" } as const;
export type NodeMode = (typeof NodeMode)[keyof typeof NodeMode];

/** Version metadata the preload exposes as `window.systemInfo`. */
export interface AppInfo {
  readonly version: string;
  readonly codename: string;
  readonly build: string;
  /** Epoch ms when the main process started; the base for the app uptime. */
  readonly startedAtMs: number;
  /** The devnet chain id in a dev-only devnet session, else null. */
  readonly devnetChainId: number | null;
  /** The active profile's chain id; the only one the wallet signs with (#188). */
  readonly chainId: number;
  /** Light hides the geth-only controls (design 1.5). */
  readonly nodeMode: NodeMode;
  /** A beacon gateway and pinned chain params exist: show Staking (#194). */
  readonly isStakingAvailable: boolean;
  /** Staking is shown and pools exist: show the Delegate controls. */
  readonly isDelegationAvailable: boolean;
}

/**
 * Error reporting status for the settings card and the first-run notice.
 * `isAvailable` is false when the build has no collector configured.
 */
export interface TelemetryState {
  readonly isAvailable: boolean;
  readonly collectorHost: string | null;
  readonly isEnabled: boolean;
  readonly isNoticeAcknowledged: boolean;
}

/** One sanitized report waiting in the local queue. */
export interface QueuedReport {
  readonly id: string;
  readonly createdMs: number;
  readonly level: string;
  readonly title: string;
  /** The exact event JSON that will be sent. */
  readonly payload: string;
}

export const NodePeerHint = {
  /** The bootnode cannot be reached over TCP: off campus or no VPN. */
  BOOTNODE_UNREACHABLE: "BOOTNODE_UNREACHABLE",
  /** The bootnode answers but no peer connects: network id or enode mismatch. */
  BOOTNODE_REACHABLE_NO_PEERS: "BOOTNODE_REACHABLE_NO_PEERS",
} as const;

/** Payload of NODE_CHANNELS.PEER_HINT (null clears it); a code the renderer localizes. */
export type NodePeerHint = (typeof NodePeerHint)[keyof typeof NodePeerHint];

/** The step the sync stall watchdog is on; payload of NODE_CHANNELS.SYNC_STALL. */
export const SyncStallStep = {
  /** Head stood still with peers ahead: static/trusted peers re-registered. */
  REREGISTER_PEERS: "reregister-peers",
  /** Still stalled: geth is restarted cleanly. */
  RESTART_NODE: "restart-node",
  /** Still stalled after the restart: the user may resync from genesis. */
  NEEDS_RESYNC: "needs-resync",
  /** geth runs but answers nothing: the user is told, nothing else happens. */
  NO_ANSWER: "no-answer",
} as const;

export type SyncStallStep = (typeof SyncStallStep)[keyof typeof SyncStallStep];

/** Where the bootnodes geth dials come from, highest priority first. */
export const BootnodeSource = {
  /** The user added nodes or turned defaults off in Settings → Network. */
  USER: "user",
  /** MAIN_VITE_BOOTNODE_ENODE baked in at build time. */
  BUILD: "build",
  /** The built-in campus bootnodes. */
  FALLBACK: "fallback",
} as const;

export type BootnodeSource =
  (typeof BootnodeSource)[keyof typeof BootnodeSource];

/** A node the user added in Settings → Network. */
export interface CustomBootnode {
  readonly enode: string;
  /** Shown instead of "Node N"; "" when the user gave none. */
  readonly label: string;
}

/** The stored node setting, and the payload of BOOTNODE_CHANNELS.SET. */
export interface BootnodeSettings {
  readonly custom: readonly CustomBootnode[];
  /** Default enodes the user turned off. */
  readonly disabled: readonly string[];
}

/** One row of the node list: a default or custom node. */
export interface BootnodeEntry {
  readonly enode: string;
  readonly label: string;
  /** Hostname or IP from the enode. */
  readonly host: string;
  readonly isDefault: boolean;
  readonly isEnabled: boolean;
}

/** Payload of BOOTNODE_CHANNELS.GET, and of a successful SET or RESET. */
export interface BootnodeState {
  /** Default nodes first, then the custom ones. */
  readonly nodes: readonly BootnodeEntry[];
  /** Where the default nodes come from, or USER when the list was changed. */
  readonly source: BootnodeSource;
  /** True when a removed node stays a bootnode of the running node until it restarts. */
  readonly isRestartPending: boolean;
}

/** Payload of BOOTNODE_CHANNELS.PROBE: one entry per probed node. */
export interface BootnodeStatus {
  readonly enode: string;
  /** TCP connect time to host:port, or null when it did not answer in time. */
  readonly latencyMs: number | null;
  /** Whether the local node is peered with it; null while the local node is stopped. */
  readonly isPeer: boolean | null;
  readonly checkedAtMs: number;
}

export const BootnodeSaveError = {
  /** No node would stay enabled. */
  EMPTY: "EMPTY",
  TOO_MANY: "TOO_MANY",
  INVALID_ENODE: "INVALID_ENODE",
  /** The node id is already in the list. */
  DUPLICATE: "DUPLICATE",
  INVALID_LABEL: "INVALID_LABEL",
} as const;

export type BootnodeSaveError =
  (typeof BootnodeSaveError)[keyof typeof BootnodeSaveError];

export interface InvalidBootnodeEntry {
  /** 1-based position among the non-empty entries. */
  readonly position: number;
  readonly value: string;
}

/** Payload of BOOTNODE_CHANNELS.SET. A rejected setting leaves the saved one in place. */
export type BootnodeSaveResult =
  | { readonly isSaved: true; readonly state: BootnodeState }
  | { readonly isSaved: false; readonly error: BootnodeSaveError };

/**
 * Localized text for a native file dialog, sent by the renderer because main
 * has no i18n runtime. Main validates it and keeps the file extensions itself.
 */
export interface DialogText {
  readonly title: string;
  /** Label of the single file-type filter, e.g. "JSON". */
  readonly filterName: string;
}

/**
 * Error codes main throws across `ipcMain.handle` in place of English text.
 * Electron wraps the message on the way to the renderer, so the renderer finds
 * the code anywhere in the message and localizes it.
 */
export const IpcErrorCode = {
  WALLET_CORRUPT: "WALLET_CORRUPT",
  WALLET_UNSUPPORTED_FORMAT: "WALLET_UNSUPPORTED_FORMAT",
  WALLET_INCORRECT_PASSWORD: "WALLET_INCORRECT_PASSWORD",
  ASSET_LOGO_LIMIT_REACHED: "ASSET_LOGO_LIMIT_REACHED",
  /** The launch-time node startup still runs (nodeStartup.ts). */
  NODE_STARTING: "NODE_STARTING",
  /** A server reported, or a transaction carries, another chain (#188). */
  CHAIN_MISMATCH: "CHAIN_MISMATCH",
  /** A geth-only action in light mode, where no local node runs. */
  LIGHT_MODE: "LIGHT_MODE",
} as const;

export type IpcErrorCode = (typeof IpcErrorCode)[keyof typeof IpcErrorCode];

/** What a wallet activity row is; also the raw value of the CSV type column. */
export const ActivityKind = {
  SEND: "send",
  RECEIVE: "receive",
  CONTRACT_CALL: "contract_call",
  CONTRACT_DEPLOY: "contract_deploy",
} as const;

export type ActivityKind = (typeof ActivityKind)[keyof typeof ActivityKind];

/**
 * One wallet activity event from the main block scan. Data only: the
 * renderer builds the localized title, subtitle and age from it.
 */
export interface WalletActivity {
  readonly id: string;
  readonly kind: ActivityKind;
  /** CMU, two decimals. */
  readonly amount: string;
  /** Unix seconds of the containing block. */
  readonly timestamp: number;
  readonly blockNumber: number;
  readonly confirmations: number;
  readonly hash?: string;
  readonly from?: string;
  /** Empty for a contract deployment. */
  readonly to: string;
  /** Set for an ERC-20 transfer; amount is then in this token. */
  readonly token?: { readonly address: string; readonly symbol: string };
}

/** Time window of the explorer miner distribution, counted back from now. */
export const MinerRange = {
  WEEK: "week",
  MONTH: "month",
  ALL: "all",
} as const;

export type MinerRange = (typeof MinerRange)[keyof typeof MinerRange];

/** What the local explorer block index is doing. */
export const ExplorerIndexPhase = {
  /** Fetching blocks: the index does not yet reach both genesis and the node head. */
  INDEXING: "indexing",
  /** Every block from genesis to the node head is indexed; new blocks follow. */
  SYNCED: "synced",
  /** The last node call failed; the index serves what it has. */
  NODE_UNREACHABLE: "node-unreachable",
  /** Not started this run (the index starts with the node or the first gateway round). */
  PAUSED: "paused",
  /** A newer CointMU made the index: it is kept untouched and not used. */
  NEWER_INDEX: "newer-index",
  /** The upgrade to the current schema failed: the index is kept, indexing stopped. */
  MIGRATION_FAILED: "migration-failed",
  /** The source disagrees with the index below what may reorg: indexing stopped, rows kept. */
  SOURCE_MISMATCH: "source-mismatch",
} as const;

export type ExplorerIndexPhase =
  (typeof ExplorerIndexPhase)[keyof typeof ExplorerIndexPhase];

/** Payload of EXPLORER_CHANNELS.GET_INDEX_STATUS. */
export interface ExplorerIndexStatus {
  readonly phase: ExplorerIndexPhase;
  /** Lowest and highest indexed block; the index is one contiguous range. Null when empty. */
  readonly lowestBlock: number | null;
  readonly highestBlock: number | null;
  /** The node head at the last successful call, null before the first one. */
  readonly nodeHead: number | null;
  /** Indexed share of blocks 0..nodeHead, 0-100. */
  readonly percent: number;
}

/** Blocks mined by one address in the requested range. */
export interface MinerShare {
  /** Lowercase 0x address. */
  readonly address: string;
  readonly blocks: number;
}

/** Payload of EXPLORER_CHANNELS.GET_MINER_DISTRIBUTION. */
export interface MinerDistributionResult {
  readonly range: MinerRange;
  /** The top miners, most blocks first. */
  readonly miners: readonly MinerShare[];
  /** Blocks of every miner beyond the top ones. */
  readonly otherBlocks: number;
  readonly totalBlocks: number;
  /** False while the index does not yet cover the whole range up to the node head. */
  readonly isComplete: boolean;
  readonly status: ExplorerIndexStatus;
}

/**
 * Localized strings the main process shows outside the renderer: the tray
 * menu and its status lines, and the quit confirmation dialog. The renderer sends them on every language
 * change; `{{name}}` placeholders are filled in main.
 */
export interface ShellText {
  /** The tray's validator line, one per ValidatorRunState (phase 14 L11). */
  readonly trayValidatorNone: string;
  readonly trayValidatorWaitingForSync: string;
  readonly trayValidatorDoppelganger: string;
  readonly trayValidatorActive: string;
  readonly trayValidatorHeld: string;
  readonly trayValidatorBlocked: string;
  readonly trayValidatorMovedOut: string;
  readonly trayValidatorExited: string;
  readonly trayOpen: string;
  readonly trayQuit: string;
  /** `{{percent}}` */
  readonly traySyncing: string;
  readonly trayWaiting: string;
  readonly traySynced: string;
  readonly trayOffline: string;
  /** `{{count}}` */
  readonly trayPeers: string;
  readonly quitConfirmTitle: string;
  readonly quitConfirmMessage: string;
  readonly quitConfirmDetail: string;
  readonly quitConfirmQuit: string;
  readonly quitConfirmCancel: string;
  readonly quitConfirmNeverAsk: string;
  /** The quit question while the validator runs (phase 15 O6). */
  readonly quitValidatorMessage: string;
  readonly quitValidatorDetail: string;
  /** The tray status while a stop waits for geth (NodeStopWait). */
  readonly trayStopWaiting: string;
  /** The question before the switch to full mode downloads geth and Nimbus. */
  readonly fullDownloadTitle: string;
  readonly fullDownloadMessage: string;
  /** `{{size}}` */
  readonly fullDownloadDetail: string;
  readonly fullDownloadConfirm: string;
  readonly fullDownloadCancel: string;
  /** The question before a validator deposit; main adds the facts itself. */
  readonly depositTitle: string;
  readonly depositMessage: string;
  readonly depositDetail: string;
  /** Label of the withdrawal address. */
  readonly depositWithdrawal: string;
  /** Label of the validator's public key. */
  readonly depositKey: string;
  readonly depositConfirm: string;
  readonly depositCancel: string;
  /** The question before a validator exit (phase 16). */
  readonly exitTitle: string;
  readonly exitMessage: string;
  readonly exitDetail: string;
  /** Label of the validator index. */
  readonly exitIndex: string;
  /** Label of the EIP-7002 fee. */
  readonly exitFee: string;
  readonly exitConfirm: string;
}

/**
 * A stop (quit, restart, update) waiting for geth to finish its startup
 * repair before it can be interrupted safely (#101).
 */
export interface NodeStopWait {
  /** Epoch ms when the stop began. */
  readonly startedAt: number;
  /** After this long the stop interrupts geth anyway. */
  readonly maxWaitMs: number;
}

/** What the desktop shell supports on this OS and desktop environment. */
export interface ShellCapabilities {
  /** False on macOS (dock convention) and on Linux desktops without a tray host. */
  readonly isTraySupported: boolean;
  /** False in development builds: start at login needs the installed app. */
  readonly isLoginItemSupported: boolean;
}

/** Why moving the chain data did not happen; the renderer localizes it. */
export const ChainDataMoveError = {
  SAME_FOLDER: "SAME_FOLDER",
  INSIDE_CURRENT: "INSIDE_CURRENT",
  /** The folder is, holds or sits in the validator data (phase 14 L15). */
  VALIDATOR_FOLDER: "VALIDATOR_FOLDER",
  NOT_EMPTY: "NOT_EMPTY",
  NOT_WRITABLE: "NOT_WRITABLE",
  NOT_ENOUGH_SPACE: "NOT_ENOUGH_SPACE",
  COPY_FAILED: "COPY_FAILED",
  VERIFY_FAILED: "VERIFY_FAILED",
  BUSY: "BUSY",
  /** The launch-time node startup still runs. */
  NODE_STARTING: "NODE_STARTING",
} as const;

export type ChainDataMoveError =
  (typeof ChainDataMoveError)[keyof typeof ChainDataMoveError];

/** Where the chain data lives and how big it is. */
/** Why "Resync from scratch" did not run or finish. */
export const ChainResyncError = {
  /** A resync, a chain data move or a recovery already runs. */
  BUSY: "BUSY",
  /** Geth's exit was not observed; the chain data was left alone. */
  NODE_STILL_RUNNING: "NODE_STILL_RUNNING",
  FAILED: "FAILED",
  /** The launch-time node startup still runs. */
  NODE_STARTING: "NODE_STARTING",
} as const;

export type ChainResyncError =
  (typeof ChainResyncError)[keyof typeof ChainResyncError];

export type ChainResyncResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: ChainResyncError };

/** Sizes shown before a resync and next to "Delete backup". */
export interface ChainResyncInfo {
  /** The chain data a resync removes and downloads again. */
  readonly chainSizeBytes: number;
  /** Quarantined chain data, or 0 when there is none. */
  readonly backupSizeBytes: number;
}

/** The ethash DAG files 1.x mining left; 0 bytes when there are none. */
export interface DagInfo {
  readonly sizeBytes: number;
}

/** The chain data a 1.x geth left (N18); 0 bytes when there is none. */
export type LegacyChainDataInfo = DagInfo;

export interface ChainDataInfo {
  readonly root: string;
  readonly sizeBytes: number;
  readonly isDefault: boolean;
}

/** A folder the user picked for the move, already checked, or why it cannot be used. */
export type ChainDataTarget =
  | { readonly path: string; readonly requiredBytes: number }
  | { readonly path: string; readonly error: ChainDataMoveError };

export type ChainDataMoveResult =
  | { readonly ok: true; readonly oldRoot: string }
  | { readonly ok: false; readonly error: ChainDataMoveError };

/** Steps of a move, sent while it runs. */
export const ChainDataMovePhase = {
  STOPPING: "stopping",
  COPYING: "copying",
  VERIFYING: "verifying",
  STARTING: "starting",
} as const;

export type ChainDataMovePhase =
  (typeof ChainDataMovePhase)[keyof typeof ChainDataMovePhase];

export interface ChainDataMoveProgress {
  readonly phase: ChainDataMovePhase;
  /** Copy progress 0-100 while copying. */
  readonly percent?: number;
}

/** An ERC-20 token found by the Transfer log scan, with a balance above zero. */
export interface DetectedToken {
  /** Lowercase contract address. */
  readonly address: string;
  /** Untrusted contract text, cleaned and length-capped; render as plain text. */
  readonly name: string;
  readonly symbol: string;
  readonly decimals: number;
  /** Raw balance in the token's smallest unit, as a decimal string. */
  readonly balance: string;
}

/** Progress of one account's Transfer log scan. */
export interface TokenScanProgress {
  readonly scannedBlock: number;
  readonly headBlock: number | null;
  readonly isComplete: boolean;
}

export interface DetectedTokens {
  readonly tokens: readonly DetectedToken[];
  readonly scan: TokenScanProgress;
}

/** An ERC-721 token the account owns, found by the Transfer log scan. */
export interface DetectedNft {
  /** Lowercase contract address. */
  readonly contract: string;
  /** Decimal token id. */
  readonly tokenId: string;
}

/** An NFT's metadata, fetched and checked in main. */
export interface NftMedia {
  readonly name: string;
  readonly description: string;
  /** A data: URL of a PNG, JPEG, GIF, WebP or SVG image, or "" when there is none. */
  readonly image: string;
}

export interface DetectedNfts {
  readonly nfts: readonly DetectedNft[];
  readonly scan: TokenScanProgress;
}

/** Custom logos by lowercase contract address; the native CMU logo is fixed. */
export type AssetLogos = Readonly<Record<string, string>>;

/** Announcement types from the signed feed (Cointmu-ORG/CointMU-Bot#22). */
export const AnnouncementType = {
  INFO: "info",
  UPDATE: "update",
  MAINTENANCE: "maintenance",
  WARNING: "warning",
} as const;

export type AnnouncementType =
  (typeof AnnouncementType)[keyof typeof AnnouncementType];

/** An announcement the desktop shows now: verified, targeted and not dismissed. */
export interface Announcement {
  readonly id: string;
  readonly type: AnnouncementType;
  readonly title: string;
  readonly message: string;
  /** An https link under an official prefix, or null. */
  readonly link: string | null;
  /** Always false for a warning. */
  readonly isDismissible: boolean;
}

/** The gateway banner states of design 1.4, plus connected and the first probe. */
export const GatewayState = {
  CONNECTING: "connecting",
  CONNECTED: "connected",
  UNREACHABLE: "unreachable",
  LOST: "lost",
  WRONG_CHAIN: "wrong-chain",
} as const;

export type GatewayState = (typeof GatewayState)[keyof typeof GatewayState];

/** Which CointMU gateway a devnet session talks to, and how that is going. */
export interface GatewayStatus {
  readonly state: GatewayState;
  /** The selected gateway's id from the build's list; never its address. */
  readonly endpointId: string | null;
  /** Last time an execution probe or call succeeded; null if never. */
  readonly lastOkAtMs: number | null;
  /** The last cross-check mismatch until the user dismisses it (design 1.3). */
  readonly mismatch: CrossCheckMismatch | null;
  /** The selected gateway's head at its last probe; null with none selected. */
  readonly head: GatewayHead | null;
}

/** A gateway's head block, and how far it is behind the best gateway's. */
export interface GatewayHead {
  readonly block: number;
  readonly lagBlocks: number;
}

/** What two gateways were compared on (design 1.3). */
export const CrossCheckKind = {
  FINALIZED_BLOCK: "finalized-block",
  FINALITY_CHECKPOINT: "finality-checkpoint",
  NONCE: "nonce",
  BALANCE: "balance",
} as const;

export type CrossCheckKind =
  (typeof CrossCheckKind)[keyof typeof CrossCheckKind];

/** Two gateways disagreed; endpoints by id only, never by address. */
export interface CrossCheckMismatch {
  readonly kind: CrossCheckKind;
  readonly selectedId: string;
  readonly otherId: string;
  /** Hash, `epoch:root`, decimal nonce, or balance in wei (decimal). */
  readonly selectedValue: string;
  readonly otherValue: string;
  readonly atMs: number;
}

export const AccountCheckOutcome = {
  AGREE: "agree",
  /** No second healthy gateway answered: the user may still send. */
  UNCHECKED: "unchecked",
  MISMATCH: "mismatch",
} as const;

/** The nonce and balance check on two gateways before a send. */
export type AccountCrossCheck =
  | { readonly outcome: typeof AccountCheckOutcome.AGREE }
  | { readonly outcome: typeof AccountCheckOutcome.UNCHECKED }
  | {
      readonly outcome: typeof AccountCheckOutcome.MISMATCH;
      readonly mismatch: CrossCheckMismatch;
    };
