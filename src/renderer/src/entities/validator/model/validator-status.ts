import type { BeaconChainSpec, BeaconValidator } from "@bridge/beacon";
import type { ValidatorPerformance } from "./validator-performance";

/** What the staking view shows for a validator's lifecycle. */
export const ValidatorState = {
  PENDING: "pending",
  ACTIVE: "active",
  EXITING: "exiting",
  SLASHED: "slashed",
  /** Forced out after its effective balance fell to the ejection balance. */
  EJECTED: "ejected",
  /** Left on its own; the balance is still locked. */
  EXITED: "exited",
  /** The network pays the balance out with its next sweep. */
  WITHDRAWABLE: "withdrawable",
  WITHDRAWN: "withdrawn",
} as const;
export type ValidatorState =
  (typeof ValidatorState)[keyof typeof ValidatorState];

/** Withdrawal credential type, from the first byte of the credentials. */
export const CredentialType = {
  BLS: "0x00",
  EXECUTION: "0x01",
  COMPOUNDING: "0x02",
  UNKNOWN: "unknown",
} as const;
export type CredentialType =
  (typeof CredentialType)[keyof typeof CredentialType];

/** Liveness in the last completed epoch; UNKNOWN while not active. */
export const Liveness = {
  ONLINE: "online",
  OFFLINE: "offline",
  UNKNOWN: "unknown",
} as const;
export type Liveness = (typeof Liveness)[keyof typeof Liveness];

export interface ValidatorView {
  readonly index: string;
  readonly pubkey: string;
  readonly state: ValidatorState;
  readonly credentialType: CredentialType;
  readonly balanceGwei: bigint;
  readonly effectiveBalanceGwei: bigint;
  readonly liveness: Liveness;
  /** Balance at or under the warning line above the ejection balance. */
  readonly isLowBalance: boolean;
}

/** Gwei above the ejection balance where the low-balance warning starts (8 CMU). */
export const LOW_BALANCE_MARGIN_GWEI = 8_000_000_000n;
const CREDENTIAL_PREFIX_LENGTH = 4;

const PENDING = new Set(["pending_initialized", "pending_queued"]);
const EXITED: Partial<Record<string, ValidatorState>> = {
  exited_unslashed: ValidatorState.EXITED,
  withdrawal_possible: ValidatorState.WITHDRAWABLE,
  withdrawal_done: ValidatorState.WITHDRAWN,
};

/**
 * Maps a beacon API validator status (Lighthouse/standard names) to the view
 * state. Slashing wins over every other status. An exited validator whose
 * effective balance is at or under the ejection balance (and above zero) was
 * ejected until its balance is paid out.
 */
export function validatorStateOf(
  validator: BeaconValidator,
  ejectionBalanceGwei: bigint,
): ValidatorState {
  const { status } = validator;
  if (validator.validator.slashed || status.endsWith("_slashed")) {
    return ValidatorState.SLASHED;
  }
  if (PENDING.has(status)) return ValidatorState.PENDING;
  if (status === "active_ongoing") return ValidatorState.ACTIVE;
  if (status === "active_exiting") return ValidatorState.EXITING;
  const exited = EXITED[status];
  if (exited === undefined) return ValidatorState.PENDING;
  if (exited === ValidatorState.WITHDRAWN) return exited;
  const effective = BigInt(validator.validator.effective_balance);
  const isEjected = effective > 0n && effective <= ejectionBalanceGwei;
  return isEjected ? ValidatorState.EJECTED : exited;
}

/** @returns The credential type from the 0x-prefixed credentials. */
export function credentialTypeOf(credentials: string): CredentialType {
  const prefix = credentials.slice(0, CREDENTIAL_PREFIX_LENGTH).toLowerCase();
  const known: readonly string[] = [
    CredentialType.BLS,
    CredentialType.EXECUTION,
    CredentialType.COMPOUNDING,
  ];
  return known.includes(prefix)
    ? (prefix as CredentialType)
    : CredentialType.UNKNOWN;
}

/**
 * @param validator - The beacon validator record.
 * @param isLive - Its liveness in the last completed epoch, if known.
 * @param spec - Chain constants, for the ejection balance.
 * @returns What the staking view shows for it.
 */
export function toValidatorView(
  validator: BeaconValidator,
  isLive: boolean | undefined,
  spec: Pick<BeaconChainSpec, "ejectionBalanceGwei">,
): ValidatorView {
  const ejection = BigInt(spec.ejectionBalanceGwei);
  const state = validatorStateOf(validator, ejection);
  const balanceGwei = BigInt(validator.balance);
  const isActive =
    state === ValidatorState.ACTIVE || state === ValidatorState.EXITING;
  let liveness: Liveness = Liveness.UNKNOWN;
  if (isActive && isLive !== undefined) {
    liveness = isLive ? Liveness.ONLINE : Liveness.OFFLINE;
  }
  return {
    index: validator.index,
    pubkey: validator.validator.pubkey,
    state,
    credentialType: credentialTypeOf(
      validator.validator.withdrawal_credentials,
    ),
    balanceGwei,
    effectiveBalanceGwei: BigInt(validator.validator.effective_balance),
    liveness,
    isLowBalance: isActive && balanceGwei <= ejection + LOW_BALANCE_MARGIN_GWEI,
  };
}

/**
 * Whether a validator with duties (active or exiting) is missing them: the
 * beacon node reports it not live in the last completed epoch, or it missed
 * attestations in the epochs its performance covers (REWARD_EPOCHS). Both
 * signals count, because liveness can read true again after the client
 * restarts while the missed epochs still show the loss.
 * @param view - Its lifecycle state and liveness.
 * @param performance - Its recent attestation results.
 * @returns True when the hero, the pill and the banner should show it offline.
 */
export function isValidatorOffline(
  view: Pick<ValidatorView, "state" | "liveness">,
  performance: Pick<ValidatorPerformance, "missedCount">,
): boolean {
  const hasDuties =
    view.state === ValidatorState.ACTIVE ||
    view.state === ValidatorState.EXITING;
  if (!hasDuties) return false;
  return view.liveness === Liveness.OFFLINE || performance.missedCount > 0;
}
