/**
 * Signed deposit data (docs/node-architecture-2.0.md 3.1, 3.2) in the
 * deposit_data JSON shape of ethstaker-deposit-cli, which CI compares it with.
 */
import { SecretKey } from "@chainsafe/blst";
import { ssz } from "@lodestar/types";
import { getAddress } from "ethers";
import { publicKeyOf } from "./keystore";
import {
  computeDomain,
  computeSigningRoot,
  DOMAIN_DEPOSIT,
  ZERO_ROOT,
} from "./signingDomain";
import { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";

/** N6: 0x01 sweeps rewards to the wallet (default), 0x02 compounds. */
export const WithdrawalPrefix = {
  EXECUTION: 0x01,
  COMPOUNDING: 0x02,
} as const;

export type WithdrawalPrefix =
  (typeof WithdrawalPrefix)[keyof typeof WithdrawalPrefix];

/** MIN_ACTIVATION_BALANCE: every 2.0 deposit is exactly 32 CMU. */
export const MIN_ACTIVATION_BALANCE_GWEI = 32_000_000_000;

const CREDENTIALS_BYTES = 32;
const ADDRESS_OFFSET = 12;
const FORK_VERSION_BYTES = 4;

export interface DepositInput {
  readonly secret: Uint8Array;
  readonly withdrawalCredentials: Uint8Array;
  /** The profile's genesis fork version. */
  readonly forkVersion: Uint8Array;
}

/** One deposit_data entry; hex without 0x, as ethstaker-deposit-cli writes. */
export interface DepositDataJson {
  readonly pubkey: string;
  readonly withdrawal_credentials: string;
  readonly amount: number;
  readonly signature: string;
  readonly deposit_message_root: string;
  readonly deposit_data_root: string;
  readonly fork_version: string;
}

/**
 * @returns `prefix ‖ 11 zero bytes ‖ address`.
 * @throws ValidatorKeyError INVALID_INPUT for a malformed address.
 */
export function withdrawalCredentials(
  prefix: WithdrawalPrefix,
  address: string,
): Uint8Array {
  let checksummed: string;
  try {
    checksummed = getAddress(address);
  } catch (error) {
    const invalid = invalidInput("Not a valid withdrawal address");
    invalid.cause = error;
    throw invalid;
  }
  const credentials = new Uint8Array(CREDENTIALS_BYTES);
  credentials[0] = prefix;
  credentials.set(Buffer.from(checksummed.slice(2), "hex"), ADDRESS_OFFSET);
  return credentials;
}

/**
 * Signs a 32 CMU deposit over the deposit domain of `forkVersion`.
 * @throws ValidatorKeyError INVALID_INPUT for a bad secret, credentials or
 *   fork version.
 */
export function buildDepositData(input: DepositInput): DepositDataJson {
  if (input.forkVersion.length !== FORK_VERSION_BYTES) {
    throw invalidInput("Fork version must be 4 bytes");
  }
  if (input.withdrawalCredentials.length !== CREDENTIALS_BYTES) {
    throw invalidInput("Withdrawal credentials must be 32 bytes");
  }
  const message = {
    pubkey: publicKeyOf(input.secret),
    withdrawalCredentials: input.withdrawalCredentials,
    amount: MIN_ACTIVATION_BALANCE_GWEI,
  };
  const domain = computeDomain(DOMAIN_DEPOSIT, input.forkVersion, ZERO_ROOT);
  const signingRoot = computeSigningRoot(
    ssz.phase0.DepositMessage,
    message,
    domain,
  );
  const signature = SecretKey.fromBytes(input.secret)
    .sign(signingRoot)
    .toBytes();
  return {
    pubkey: hex(message.pubkey),
    withdrawal_credentials: hex(message.withdrawalCredentials),
    amount: message.amount,
    signature: hex(signature),
    deposit_message_root: hex(ssz.phase0.DepositMessage.hashTreeRoot(message)),
    deposit_data_root: hex(
      ssz.phase0.DepositData.hashTreeRoot({ ...message, signature }),
    ),
    fork_version: hex(input.forkVersion),
  };
}

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

function invalidInput(message: string): ValidatorKeyError {
  return new ValidatorKeyError(ValidatorKeyErrorCode.INVALID_INPUT, message);
}
