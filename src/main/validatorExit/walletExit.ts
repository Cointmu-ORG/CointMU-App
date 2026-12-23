/**
 * The exit by the wallet when the validator key is lost (EIP-7002, design
 * 3.5), in the steps of a deposit: main prepares, the wallet signs in the
 * renderer, main checks, asks once more and sends.
 */
import type { PreparedWalletExit } from "../../bridge/validator-exit";
import { ValidatorKeyErrorCode } from "../../bridge/validator-keys";
import type { NodeRpc } from "../validatorDeposit/depositRecord";
import { sendSignedCall, signedCallHash } from "../validatorDeposit/signedCall";
import { currentEpoch } from "../validatorKeys/importKey";
import { exitRequestTransaction } from "./exitRequest";
import { refuse } from "./exitSubject";
import { type ExitDeps, requireParams } from "./keyExit";

export interface WalletExitDeps extends ExitDeps {
  readonly chainId: number;
  /** The active wallet account. */
  readonly walletAddress: () => string | null;
  readonly rpc: NodeRpc;
}

export interface WalletExitSession {
  readonly prepare: (index: string) => Promise<PreparedWalletExit>;
  readonly submit: (raw: string) => Promise<string>;
  readonly cancel: () => void;
}

async function prepareExit(
  deps: WalletExitDeps,
  index: string,
): Promise<PreparedWalletExit> {
  const epoch = currentEpoch(requireParams(deps), deps.vault.now());
  const wallet =
    deps.walletAddress() ??
    refuse(ValidatorKeyErrorCode.NO_WALLET, "No wallet account is active");
  const { pubkey, withdrawalAddress } = await deps.readSubject(index, epoch);
  // The chain ignores a request from any other address, and keeps the fee.
  if (withdrawalAddress?.toLowerCase() !== wallet.toLowerCase()) {
    refuse(
      ValidatorKeyErrorCode.EXIT_WRONG_WALLET,
      `Validator ${index} pays out to another address`,
    );
  }
  const transaction = await exitRequestTransaction(deps.rpc, pubkey);
  return { index, pubkey, withdrawalAddress: wallet, transaction };
}

/**
 * @param deps - The network, the active wallet and the confirmation.
 * @returns The commands; one exit request is prepared at a time.
 */
export function createWalletExitSession(
  deps: WalletExitDeps,
): WalletExitSession {
  let prepared: PreparedWalletExit | null = null;
  const cancel = (): void => {
    prepared = null;
  };
  return {
    cancel,
    async prepare(index) {
      cancel();
      const exit = await prepareExit(deps, index);
      prepared = exit;
      return exit;
    },
    async submit(raw) {
      const exit =
        prepared ??
        refuse(ValidatorKeyErrorCode.EXIT_EXPIRED, "No exit is prepared");
      const { transaction, withdrawalAddress: from } = exit;
      const txHash =
        signedCallHash(raw, { transaction, from, chainId: deps.chainId }) ??
        refuse(
          ValidatorKeyErrorCode.EXIT_TX_MISMATCH,
          "The signed transaction is not the prepared exit",
        );
      if (!(await deps.confirm(exit, transaction.value))) {
        refuse(ValidatorKeyErrorCode.EXIT_DECLINED, "The user declined");
      }
      const result = await sendSignedCall(deps.rpc, { raw, txHash });
      if (result.kind !== "sent") {
        refuse(
          result.kind === "unknown"
            ? ValidatorKeyErrorCode.EXIT_UNKNOWN
            : ValidatorKeyErrorCode.EXIT_REFUSED,
          `Exit request ${result.kind}: ${result.reason}`,
        );
      }
      cancel();
      return txHash;
    },
  };
}
