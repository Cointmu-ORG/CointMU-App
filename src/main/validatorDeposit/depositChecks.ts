/**
 * Checks 1-6 of design 3.2, over a finished deposit. The deposit contract
 * checks only the data root, so a deposit that fails one of these would lose
 * the 32 CMU without an error.
 */
import { PublicKey, Signature, verify } from "@chainsafe/blst";
import { ssz } from "@lodestar/types";
import type { WithdrawalKind } from "../../bridge/validator-deposit";
import type { DepositDataJson } from "../validatorKeys/depositData";
import {
  computeDomain,
  computeSigningRoot,
  DOMAIN_DEPOSIT,
  ZERO_ROOT,
} from "../validatorKeys/signingDomain";
import {
  ValidatorKeyError,
  ValidatorKeyErrorCode,
} from "../validatorKeys/validatorKeyError";

/** MIN_ACTIVATION_BALANCE, written again so a wrong constant cannot hide. */
const DEPOSIT_GWEI = 32_000_000_000;
const CREDENTIALS_PADDING = "00".repeat(11);

/** What the deposit must say, from the keystore, the wallet and the profile. */
export interface ExpectedDeposit {
  readonly pubkey: string;
  readonly kind: WithdrawalKind;
  readonly withdrawalAddress: string;
  readonly forkVersion: string;
}

const bytesOf = (hex: string): Uint8Array => Buffer.from(hex, "hex");
const hexOf = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");
/** Lowercase, without 0x, as DepositDataJson has it. */
const bare = (hex: string): string => hex.toLowerCase().replace(/^0x/, "");

type DepositMessage = ReturnType<typeof ssz.phase0.DepositMessage.defaultValue>;

function messageOf(data: DepositDataJson): DepositMessage {
  return {
    pubkey: bytesOf(data.pubkey),
    withdrawalCredentials: bytesOf(data.withdrawal_credentials),
    amount: data.amount,
  };
}

function isSignatureValid(data: DepositDataJson): boolean {
  const domain = computeDomain(
    DOMAIN_DEPOSIT,
    bytesOf(data.fork_version),
    ZERO_ROOT,
  );
  const root = computeSigningRoot(
    ssz.phase0.DepositMessage,
    messageOf(data),
    domain,
  );
  try {
    const key = PublicKey.fromBytes(bytesOf(data.pubkey), true);
    const signature = Signature.fromBytes(bytesOf(data.signature), true);
    return verify(root, key, signature);
  } catch {
    // blst throws on bytes that are no curve point: not a valid signature.
    return false;
  }
}

/**
 * @param data - The signed deposit.
 * @param expected - What it must contain.
 * @throws ValidatorKeyError DEPOSIT_DATA_INVALID naming the first field that
 *   is wrong.
 */
export function checkDepositData(
  data: DepositDataJson,
  expected: ExpectedDeposit,
): void {
  const credentials =
    bare(expected.kind) +
    CREDENTIALS_PADDING +
    bare(expected.withdrawalAddress);
  const message = messageOf(data);
  const signature = bytesOf(data.signature);
  const checks: readonly (readonly [string, () => boolean])[] = [
    ["1 pubkey", () => data.pubkey === bare(expected.pubkey)],
    [
      "2 withdrawal_credentials",
      () => data.withdrawal_credentials === credentials,
    ],
    ["3 amount", () => data.amount === DEPOSIT_GWEI],
    ["4 fork_version", () => data.fork_version === bare(expected.forkVersion)],
    [
      "5 deposit_message_root",
      () =>
        data.deposit_message_root ===
        hexOf(ssz.phase0.DepositMessage.hashTreeRoot(message)),
    ],
    [
      "5 deposit_data_root",
      () =>
        data.deposit_data_root ===
        hexOf(ssz.phase0.DepositData.hashTreeRoot({ ...message, signature })),
    ],
    ["6 signature", () => isSignatureValid(data)],
  ];
  const failed = checks.find(([, isOk]) => !isOk());
  if (failed === undefined) return;
  throw new ValidatorKeyError(
    ValidatorKeyErrorCode.DEPOSIT_DATA_INVALID,
    `Deposit check ${failed[0]} failed`,
  );
}
