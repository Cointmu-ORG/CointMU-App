/**
 * Beacon API read results that main hands to the renderer
 * (src/main/beacon/beaconClient.ts). Field names and decimal-string numbers
 * are the beacon API's own; main checks each response against these shapes.
 */

export interface BeaconValidator {
  readonly index: string;
  readonly balance: string;
  readonly status: string;
  readonly validator: {
    readonly pubkey: string;
    readonly effective_balance: string;
    readonly slashed: boolean;
    readonly activation_epoch: string;
    readonly exit_epoch: string;
    readonly withdrawable_epoch: string;
    /** 0x00 BLS, 0x01 execution address, 0x02 compounding (EIP-7251). */
    readonly withdrawal_credentials: string;
  };
}

export interface BeaconBalance {
  readonly index: string;
  readonly balance: string;
}

export interface BeaconLiveness {
  readonly index: string;
  readonly is_live: boolean;
}

interface AttestationRewardParts {
  readonly head: string;
  readonly target: string;
  readonly source: string;
}

export interface BeaconAttestationRewards {
  readonly ideal_rewards: readonly (AttestationRewardParts & {
    readonly effective_balance: string;
  })[];
  readonly total_rewards: readonly (AttestationRewardParts & {
    readonly validator_index: string;
  })[];
}

export interface BeaconSyncCommitteeReward {
  readonly validator_index: string;
  readonly reward: string;
}

export interface BeaconAttesterDuty {
  readonly pubkey: string;
  readonly validator_index: string;
  readonly committee_index: string;
  readonly committee_length: string;
  readonly committees_at_slot: string;
  readonly validator_committee_index: string;
  readonly slot: string;
}

export interface BeaconSyncDuty {
  readonly pubkey: string;
  readonly validator_index: string;
  readonly validator_sync_committee_indices: readonly string[];
}

export interface BeaconProposerDuty {
  readonly pubkey: string;
  readonly validator_index: string;
  readonly slot: string;
}

/** Chain constants from /eth/v1/config/spec that the staking view needs. */
export interface BeaconChainSpec {
  readonly slotDurationMs: number;
  readonly slotsPerEpoch: number;
  /** A validator whose effective balance falls to this is ejected, in gwei. */
  readonly ejectionBalanceGwei: string;
  /** Epochs a validator must be active before it can exit. */
  readonly shardCommitteePeriod: number;
  /** Epochs from the exit until the balance can be withdrawn, at least. */
  readonly minWithdrawabilityDelay: number;
}

/** Head slot, finality and node sync state, read together. */
export interface BeaconChainHead {
  readonly headSlot: number;
  readonly finalizedEpoch: number;
  readonly justifiedEpoch: number;
  readonly isSyncing: boolean;
  readonly isOptimistic: boolean;
  /** The beacon node lost its execution client. */
  readonly isElOffline: boolean;
  readonly syncDistance: number;
}

/**
 * `window.api.beacon`: read-only beacon queries through main and the
 * chain-checked gateways (with none, every call rejects). A state or block id is head, genesis,
 * finalized, justified, a slot or a 0x root; ids are decimal validator
 * indices or 0x pubkeys, indices are decimal only. A call rejects on bad
 * input, a timeout, an HTTP error or an unexpected response shape.
 */
export interface BeaconApi {
  /** Slot length from the chain spec (SLOT_DURATION_MS or SECONDS_PER_SLOT). */
  readonly slotDurationMs: () => Promise<number>;
  readonly chainSpec: () => Promise<BeaconChainSpec>;
  readonly chainHead: () => Promise<BeaconChainHead>;
  readonly validators: (
    stateId: string,
    ids: readonly string[],
  ) => Promise<BeaconValidator[]>;
  readonly validatorBalances: (
    stateId: string,
    ids: readonly string[],
  ) => Promise<BeaconBalance[]>;
  readonly liveness: (
    epoch: number,
    indices: readonly string[],
  ) => Promise<BeaconLiveness[]>;
  readonly attestationRewards: (
    epoch: number,
    ids: readonly string[],
  ) => Promise<BeaconAttestationRewards>;
  readonly syncCommitteeRewards: (
    blockId: string,
    ids: readonly string[],
  ) => Promise<BeaconSyncCommitteeReward[]>;
  readonly attesterDuties: (
    epoch: number,
    indices: readonly string[],
  ) => Promise<BeaconAttesterDuty[]>;
  readonly syncDuties: (
    epoch: number,
    indices: readonly string[],
  ) => Promise<BeaconSyncDuty[]>;
  readonly proposerDuties: (epoch: number) => Promise<BeaconProposerDuty[]>;
  /**
   * The network's active validators at head, counted in main and cached
   * there per epoch; null while the gateway refuses the validator list.
   */
  readonly activeValidatorCount: () => Promise<number | null>;
}
