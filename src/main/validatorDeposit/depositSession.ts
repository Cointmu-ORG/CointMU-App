/**
 * The deposit flow in main (design 3.2): prepare builds and checks the
 * deposit, the wallet signs it in the renderer, submit checks what was
 * signed, asks the user once more, and sends it.
 */
import {
  DepositState,
  type PreparedDeposit,
  WithdrawalKind,
} from "../../bridge/validator-deposit";
import { ValidatorKeyState } from "../../bridge/validator-keys";
import type { ChainParams } from "../network/networkProfiles";
import {
  buildDepositData,
  type DepositDataJson,
  WithdrawalPrefix,
  withdrawalCredentials,
} from "../validatorKeys/depositData";
import { readActiveKeystore } from "../validatorKeys/keyFiles";
import {
  readKeyRecord,
  readKeyState,
  type ValidatorKeyRecord,
} from "../validatorKeys/keyRecord";
import { decryptKeystore } from "../validatorKeys/keystore";
import type { KeyVault } from "../validatorKeys/keyVault";
import { loadPassword } from "../validatorKeys/passwordStore";
import {
  ValidatorKeyError,
  ValidatorKeyErrorCode,
} from "../validatorKeys/validatorKeyError";
import type { DepositSubject } from "./depositChainChecks";
import { checkDepositData } from "./depositChecks";
import {
  isTransactionKnown,
  type NodeRpc,
  readDepositState,
  writeDepositRecord,
} from "./depositRecord";
import { checkSignedDeposit, depositTransaction } from "./depositTransaction";

const PREFIXES: Record<WithdrawalKind, WithdrawalPrefix> = {
  [WithdrawalKind.SWEEP]: WithdrawalPrefix.EXECUTION,
  [WithdrawalKind.COMPOUNDING]: WithdrawalPrefix.COMPOUNDING,
};

export interface DepositDeps {
  readonly vault: KeyVault;
  readonly chainId: number;
  /** Null on a network that has no beacon chain yet. */
  readonly chainParams: () => ChainParams | null;
  /** The active wallet account. */
  readonly walletAddress: () => string | null;
  /** The contract cross-check and check 7; throws to refuse. */
  readonly checkOnChain: (subject: DepositSubject) => Promise<void>;
  readonly rpc: NodeRpc;
  /** The native confirmation (design 7.1). */
  readonly confirm: (deposit: PreparedDeposit) => Promise<boolean>;
}

export interface DepositSession {
  readonly state: () => Promise<DepositState>;
  readonly prepare: (kind: WithdrawalKind) => Promise<PreparedDeposit>;
  readonly submit: (raw: string) => Promise<string>;
  readonly cancel: () => void;
}

function refuse(code: ValidatorKeyErrorCode, message: string): never {
  throw new ValidatorKeyError(code, message);
}

function requireKey(deps: DepositDeps): ValidatorKeyRecord {
  return (
    readKeyRecord(deps.vault.store) ??
    refuse(ValidatorKeyErrorCode.NO_KEY, "This install has no validator key")
  );
}

function requireParams(deps: DepositDeps): ChainParams {
  return (
    deps.chainParams() ??
    refuse(
      ValidatorKeyErrorCode.UNSUPPORTED_NETWORK,
      "This network has no validators yet",
    )
  );
}

const stateOf = (deps: DepositDeps, pubkey: string): Promise<DepositState> =>
  readDepositState(deps.vault.store, deps.rpc, {
    pubkey,
    wallet: deps.walletAddress(),
  });

/** Everything that can change between prepare and submit. */
async function requireDepositable(
  deps: DepositDeps,
  pubkey: string,
  contract: string,
): Promise<void> {
  const { store } = deps.vault;
  if (readKeyState(store, pubkey) !== ValidatorKeyState.ACTIVE_HERE) {
    refuse(
      ValidatorKeyErrorCode.KEY_NOT_ACTIVE,
      "The validator key does not run on this install",
    );
  }
  if ((await stateOf(deps, pubkey)) !== DepositState.NOT_SENT) {
    refuse(ValidatorKeyErrorCode.DEPOSIT_SENT, "A deposit was already sent");
  }
  await deps.checkOnChain({ pubkey, chainId: deps.chainId, contract });
}

async function signDeposit(
  vault: KeyVault,
  key: ValidatorKeyRecord,
  credentials: Uint8Array,
  forkVersion: string,
): Promise<DepositDataJson> {
  const keystore = await readActiveKeystore(vault.nodeRoot, key.pubkey);
  const password = await loadPassword(vault.passwords, key);
  const secret = await decryptKeystore(keystore, password);
  try {
    return buildDepositData({
      secret,
      withdrawalCredentials: credentials,
      forkVersion: Buffer.from(forkVersion.slice(2), "hex"),
    });
  } finally {
    secret.fill(0);
  }
}

async function prepareDeposit(
  deps: DepositDeps,
  kind: WithdrawalKind,
): Promise<PreparedDeposit> {
  const { genesisForkVersion: forkVersion, depositContract } =
    requireParams(deps);
  const key = requireKey(deps);
  const { pubkey } = key;
  const withdrawalAddress =
    deps.walletAddress() ??
    refuse(ValidatorKeyErrorCode.NO_WALLET, "No wallet account is active");
  await requireDepositable(deps, pubkey, depositContract.address);
  const credentials = withdrawalCredentials(PREFIXES[kind], withdrawalAddress);
  const data = await signDeposit(deps.vault, key, credentials, forkVersion);
  checkDepositData(data, { pubkey, kind, withdrawalAddress, forkVersion });
  const transaction = depositTransaction(data, depositContract.address);
  return { pubkey, kind, withdrawalAddress, transaction };
}

/** Records the deposit first, so a crash cannot lead to a second one. */
async function broadcast(
  deps: DepositDeps,
  deposit: PreparedDeposit,
  signed: { readonly raw: string; readonly txHash: string },
): Promise<void> {
  const { store, now } = deps.vault;
  writeDepositRecord(store, {
    pubkey: deposit.pubkey,
    txHash: signed.txHash,
    from: deposit.withdrawalAddress,
    sentAtMs: now(),
  });
  const sent = await deps.rpc("eth_sendRawTransaction", [signed.raw]);
  if ("result" in sent) return;
  // A server can take the transaction and still fail to answer.
  const isKnown = await isTransactionKnown(deps.rpc, signed.txHash);
  if (isKnown === true) return;
  if (isKnown === null) {
    refuse(
      ValidatorKeyErrorCode.BROADCAST_UNKNOWN,
      `No server says whether the deposit was sent: ${sent.error.message}`,
    );
  }
  writeDepositRecord(store, null);
  refuse(
    ValidatorKeyErrorCode.BROADCAST_FAILED,
    `The network refused the deposit: ${sent.error.message}`,
  );
}

/**
 * @param deps - The vault, the network and the confirmation.
 * @returns The deposit commands; one deposit is prepared at a time.
 */
export function createDepositSession(deps: DepositDeps): DepositSession {
  let prepared: PreparedDeposit | null = null;
  const cancel = (): void => {
    prepared = null;
  };
  return {
    cancel,
    async state() {
      const key = readKeyRecord(deps.vault.store);
      return key === null ? DepositState.NOT_SENT : stateOf(deps, key.pubkey);
    },
    async prepare(kind) {
      cancel();
      const deposit = await prepareDeposit(deps, kind);
      prepared = deposit;
      return deposit;
    },
    async submit(raw) {
      const deposit =
        prepared ??
        refuse(ValidatorKeyErrorCode.DEPOSIT_EXPIRED, "No deposit is prepared");
      const txHash = checkSignedDeposit(raw, deposit, deps.chainId);
      if (!(await deps.confirm(deposit))) {
        refuse(ValidatorKeyErrorCode.DEPOSIT_DECLINED, "The user declined");
      }
      await requireDepositable(deps, deposit.pubkey, deposit.transaction.to);
      await broadcast(deps, deposit, { raw, txHash });
      cancel();
      return txHash;
    },
  };
}
