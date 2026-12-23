/**
 * The execution-layer exit (EIP-7002): a call from the withdrawal address to
 * the withdrawal request contract, for a validator whose keys are lost.
 */
import type { PreparedCall } from "../../bridge/validator-exit";
import { ValidatorKeyErrorCode } from "../../bridge/validator-keys";
import type { NodeRpc } from "../validatorDeposit/depositRecord";
import { refuse } from "./exitSubject";

/** The same address on every chain that has Prague. */
export const WITHDRAWAL_REQUEST_CONTRACT =
  "0x00000961Ef480Eb55e80D19ad83579A64c007002";
/** 0.1 CMU. The fee starts at 1 wei and grows with the queue. */
export const MAX_EXIT_FEE_WEI = 10n ** 17n;

/** An amount of 0 gwei (8 bytes) asks for a full exit. */
const FULL_EXIT_AMOUNT = "00".repeat(8);
const FEE_WORD = /^0x[0-9a-f]{64}$/i;

/** The contract answers its current fee to a call without data. */
async function readFee(rpc: NodeRpc): Promise<bigint> {
  const call = { to: WITHDRAWAL_REQUEST_CONTRACT };
  const answer = await rpc("eth_call", [call, "latest"]);
  const word = "result" in answer ? answer.result : null;
  if (typeof word !== "string" || !FEE_WORD.test(word)) {
    return refuse(ValidatorKeyErrorCode.EXIT_UNAVAILABLE, "No exit fee");
  }
  const fee = BigInt(word);
  if (fee > MAX_EXIT_FEE_WEI) {
    refuse(ValidatorKeyErrorCode.EXIT_UNAVAILABLE, `Exit fee: ${fee} wei`);
  }
  return fee;
}

/**
 * @param rpc - A node call.
 * @param pubkey - The validator's 0x public key.
 * @returns The call the withdrawal address signs.
 * @throws {ValidatorKeyError} EXIT_UNAVAILABLE when the chain has no such
 *   contract, or its fee cannot be read or is above MAX_EXIT_FEE_WEI.
 */
export async function exitRequestTransaction(
  rpc: NodeRpc,
  pubkey: string,
): Promise<PreparedCall> {
  return {
    to: WITHDRAWAL_REQUEST_CONTRACT,
    value: (await readFee(rpc)).toString(),
    data: `${pubkey}${FULL_EXIT_AMOUNT}`,
  };
}
