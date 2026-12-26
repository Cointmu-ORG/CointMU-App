export const NODE_CHANNELS = {
  RECOVERY: "node:recovery",
  RETRY: "node:retry",
  GET_RECOVERY_STATE: "node:get-recovery-state",
  PEER_HINT: "node:peer-hint",
  GET_PEER_HINT: "node:get-peer-hint",
  SYNC_STALL: "node:sync-stall",
  GET_SYNC_STALL: "node:get-sync-stall",
  STOP_WAIT: "node:stop-wait",
  GET_STOP_WAIT: "node:get-stop-wait",
  IS_STARTING: "node:is-starting",
  STARTUP_DONE: "node:startup-done",
  GET_FULL_MODE_AVAILABILITY: "node:get-full-mode-availability",
  SET_MODE: "node:setMode",
  GET_MODE: "node:getMode",
  MODE_CHANGED: "node:modeChanged",
  GET_FULL_PROGRESS: "node:get-full-progress",
} as const;

export const BOOTNODE_CHANNELS = {
  GET: "bootnode:get",
  SET: "bootnode:set",
  RESET: "bootnode:reset",
  PROBE: "bootnode:probe",
} as const;

export const RPC_CHANNELS = {
  CALL: "rpc:call",
} as const;

export const SYSTEM_CHANNELS = {
  GET_APP_INFO: "system:get-app-info",
} as const;

export const DIAGNOSTICS_CHANNELS = {
  OPEN_LOGS_FOLDER: "diagnostics:open-logs-folder",
  COPY_RECENT_LOGS: "diagnostics:copy-recent-logs",
  GET_TELEMETRY_STATE: "diagnostics:get-telemetry-state",
  SET_TELEMETRY_ENABLED: "diagnostics:set-telemetry-enabled",
  ACKNOWLEDGE_NOTICE: "diagnostics:acknowledge-notice",
  LIST_QUEUED_REPORTS: "diagnostics:list-queued-reports",
  CLEAR_QUEUED_REPORTS: "diagnostics:clear-queued-reports",
  EXPORT_BUNDLE: "diagnostics:export-bundle",
} as const;

export const EXPLORER_CHANNELS = {
  GET_MINER_DISTRIBUTION: "explorer:get-miner-distribution",
  GET_INDEX_STATUS: "explorer:get-index-status",
  REBUILD_INDEX: "explorer:rebuild-index",
} as const;

/** Enum commands only: no channel takes a path, a URL or a public key (N11). */
export const VALIDATOR_KEY_CHANNELS = {
  GET_SUMMARY: "validator:get-summary",
  CREATE_BEGIN: "validator:create-begin",
  CREATE_CONFIRM: "validator:create-confirm",
  CREATE_CANCEL: "validator:create-cancel",
  IMPORT_PICK_KEYSTORE: "validator:import-pick-keystore",
  IMPORT_PICK_SLASHING: "validator:import-pick-slashing",
  IMPORT: "validator:import",
  IMPORT_CANCEL: "validator:import-cancel",
  EXPORT_SLASHING: "validator:export-slashing",
} as const;

/** Move out (phase 14 L12): a password and dialog text in, a boolean out. */
export const VALIDATOR_MOVE_CHANNELS = {
  MOVE_OUT: "validator:move-out",
} as const;

/** The validator's run state (phase 14 L8, L10): enums out, nothing in. */
export const VALIDATOR_RUN_CHANNELS = {
  /** The run state now. */
  GET_RUN_STATE: "validator:get-run-state",
  /** Main pushes each new run state. */
  RUN_STATE: "validator:run-state",
  /** "I stopped the other one" on the blocked alert. */
  CONFIRM_OTHER_STOPPED: "validator:confirm-other-stopped",
  /** Main says that a sleep waits to be shown (phase 15 O9). */
  SLEEP_REPORT: "validator:sleep-report",
  /** Takes the sleep's length in ms, once. */
  TAKE_SLEEP_MS: "validator:take-sleep-ms",
} as const;

/** The 32 CMU deposit (design 3.2): an enum and a signed transaction come in. */
export const VALIDATOR_DEPOSIT_CHANNELS = {
  GET_STATE: "validator:deposit-state",
  PREPARE: "validator:deposit-prepare",
  SUBMIT: "validator:deposit-submit",
  CANCEL: "validator:deposit-cancel",
} as const;

/** Ending a validator (design 3.5): an index or a signed transaction in. */
export const VALIDATOR_EXIT_CHANNELS = {
  SUBMIT: "validator:exit-submit",
  WALLET_PREPARE: "validator:exit-wallet-prepare",
  WALLET_SUBMIT: "validator:exit-wallet-submit",
  WALLET_CANCEL: "validator:exit-wallet-cancel",
} as const;

export const SHELL_CHANNELS = {
  SET_TEXT: "shell:set-text",
  GET_CAPABILITIES: "shell:get-capabilities",
} as const;

export const CHAINDATA_CHANNELS = {
  GET_INFO: "chaindata:get-info",
  PICK_TARGET: "chaindata:pick-target",
  MOVE: "chaindata:move",
  DELETE_OLD: "chaindata:delete-old",
  PROGRESS: "chaindata:progress",
  GET_RESYNC_INFO: "chaindata:get-resync-info",
  RESYNC: "chaindata:resync",
  DELETE_BACKUP: "chaindata:delete-backup",
} as const;

export const CLIPBOARD_CHANNELS = {
  COPY_SENSITIVE: "clipboard:copy-sensitive",
} as const;

export const TOKEN_CHANNELS = {
  GET_DETECTED: "tokens:get-detected",
  GET_DETECTED_NFTS: "tokens:get-detected-nfts",
  FETCH_NFT_MEDIA: "tokens:fetch-nft-media",
  CHANGED: "tokens:changed",
} as const;

export const ASSET_LOGO_CHANNELS = {
  GET_ALL: "asset-logos:get-all",
  SET: "asset-logos:set",
  RESET: "asset-logos:reset",
} as const;

export const MAINTENANCE_CHANNELS = {
  CLEAR_CACHE: "maintenance:clear-cache",
  GET_DAG_INFO: "maintenance:get-dag-info",
  DELETE_DAG: "maintenance:delete-dag",
  GET_LEGACY_CHAIN_DATA_INFO: "maintenance:get-legacy-chain-data-info",
  DELETE_LEGACY_CHAIN_DATA: "maintenance:delete-legacy-chain-data",
} as const;

export const ANNOUNCEMENT_CHANNELS = {
  LIST: "announcements:list",
  DISMISS: "announcements:dismiss",
} as const;

/** Fork and mandatory-update notices (design 6). */
export const UPDATE_NOTICE_CHANNELS = {
  LIST: "update-notice:list",
  CHANGED: "update-notice:changed",
  OPEN_RELEASE_PAGE: "update-notice:open-release-page",
} as const;

/** Gateway status of a devnet session (design 1.4); null in a local-node session. */
export const GATEWAY_CHANNELS = {
  GET_STATUS: "gateway:get-status",
  STATUS: "gateway:status",
  RETRY: "gateway:retry",
  /** Nonce and balance on two gateways before a send (design 1.3). */
  CROSS_CHECK_ACCOUNT: "gateway:cross-check-account",
  DISMISS_MISMATCH: "gateway:dismiss-mismatch",
} as const;

/** Read-only beacon API queries through the chain-checked gateways, every profile. */
export const BEACON_CHANNELS = {
  SLOT_DURATION_MS: "beacon:slot-duration-ms",
  CHAIN_SPEC: "beacon:chain-spec",
  CHAIN_HEAD: "beacon:chain-head",
  VALIDATORS: "beacon:validators",
  VALIDATOR_BALANCES: "beacon:validator-balances",
  LIVENESS: "beacon:liveness",
  ATTESTATION_REWARDS: "beacon:attestation-rewards",
  SYNC_COMMITTEE_REWARDS: "beacon:sync-committee-rewards",
  ATTESTER_DUTIES: "beacon:attester-duties",
  SYNC_DUTIES: "beacon:sync-duties",
  PROPOSER_DUTIES: "beacon:proposer-duties",
  ACTIVE_VALIDATOR_COUNT: "beacon:active-validator-count",
} as const;
