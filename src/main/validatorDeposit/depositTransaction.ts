import { Interface } from "ethers";
import {
  DEPOSIT_FUNCTION,
  type PreparedDeposit,
} from "../../bridge/validator-deposit";
import type { DepositDataJson } from "../validatorKeys/depositData";
import {
  ValidatorKeyError,
  ValidatorKeyErrorCode,
} from "../validatorKeys/validatorKeyError";
import { signedCallHash } from "./signedCall";

const DEPOSIT_ABI = new Interface([DEPOSIT_FUNCTION]);
const WEI_PER_GWEI = 10n ** 9n;

/**
 * @param data - A deposit that passed checks 1-6.
 * @param contract - The profile's deposit contract.
 * @returns The call the wallet signs.
 */
export function depositTransaction(
  data: DepositDataJson,
  contract: string,
): PreparedDeposit["transaction"] {
  return {
    to: contract,
    value: (BigInt(data.amount) * WEI_PER_GWEI).toString(),
    data: DEPOSIT_ABI.encodeFunctionData("deposit", [
      `0x${data.pubkey}`,
      `0x${data.withdrawal_credentials}`,
      `0x${data.signature}`,
      `0x${data.deposit_data_root}`,
    ]),
  };
}

/**
 * @param raw - The signed, serialized transaction.
 * @param prepared - The deposit main prepared.
 * @param chainId - The profile's chain ID.
 * @returns The transaction hash.
 * @throws ValidatorKeyError DEPOSIT_TX_MISMATCH unless the active wallet
 *   signed exactly the prepared call on this chain.
 */
export function checkSignedDeposit(
  raw: string,
  prepared: PreparedDeposit,
  chainId: number,
): string {
  const { transaction, withdrawalAddress: from } = prepared;
  const hash = signedCallHash(raw, { transaction, from, chainId });
  if (hash !== null) return hash;
  throw new ValidatorKeyError(
    ValidatorKeyErrorCode.DEPOSIT_TX_MISMATCH,
    "The signed transaction is not the prepared deposit",
  );
}
