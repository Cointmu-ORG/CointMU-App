/**
 * The voluntary exit of this install's validator key (design 3.5): check the
 * chain and the typed index, ask once more, sign, send.
 */
import { ValidatorKeyErrorCode } from "../../bridge/validator-keys";
import type { ChainParams } from "../network/networkProfiles";
import { currentEpoch } from "../validatorKeys/importKey";
import { inKeyFileOrder, readKeystore } from "../validatorKeys/keyFiles";
import {
  readKeyRecord,
  setExitSentMs,
  type ValidatorKeyRecord,
} from "../validatorKeys/keyRecord";
import { decryptKeystore } from "../validatorKeys/keystore";
import type { KeyVault } from "../validatorKeys/keyVault";
import { loadPassword } from "../validatorKeys/passwordStore";
import { type ExitSubject, refuse } from "./exitSubject";
import { signVoluntaryExit, type SignedVoluntaryExit } from "./voluntaryExit";

export interface ExitDeps {
  readonly vault: KeyVault;
  /** Null on a network that has no beacon chain yet. */
  readonly chainParams: () => ChainParams | null;
  /** readExitSubject on the session's beacon servers. */
  readonly readSubject: (id: string, epoch: number) => Promise<ExitSubject>;
  /** The native confirmation (design 7.1). */
  readonly confirm: (
    subject: ExitSubject,
    feeWei: string | null,
  ) => Promise<boolean>;
}

export interface KeyExitDeps extends ExitDeps {
  /** @throws {ValidatorKeyError} EXIT_REFUSED when no server took it. */
  readonly broadcast: (exit: SignedVoluntaryExit) => Promise<void>;
}

/** @throws {ValidatorKeyError} UNSUPPORTED_NETWORK without a beacon chain. */
export function requireParams(
  deps: Pick<ExitDeps, "chainParams">,
): ChainParams {
  return (
    deps.chainParams() ??
    refuse(
      ValidatorKeyErrorCode.UNSUPPORTED_NETWORK,
      "This network has no validators yet",
    )
  );
}

async function signWithKey(
  vault: KeyVault,
  key: ValidatorKeyRecord,
  params: ChainParams,
  index: string,
): Promise<SignedVoluntaryExit> {
  const keystore = await inKeyFileOrder(() =>
    readKeystore(vault.nodeRoot, key.pubkey),
  );
  if (keystore === null) {
    return refuse(ValidatorKeyErrorCode.NO_KEY, "The keystore is gone");
  }
  const password = await loadPassword(vault.passwords, key);
  const secret = await decryptKeystore(keystore, password);
  try {
    return signVoluntaryExit(params, {
      secret,
      epoch: currentEpoch(params, vault.now()),
      validatorIndex: Number(index),
    });
  } finally {
    secret.fill(0);
  }
}

/**
 * @param deps - The vault, the network and the confirmation.
 * @param typedIndex - The validator index the user typed.
 * @throws {ValidatorKeyError} NO_KEY, UNSUPPORTED_NETWORK, the refusals of
 *   readExitSubject, EXIT_INDEX_MISMATCH, EXIT_DECLINED,
 *   PASSWORD_UNAVAILABLE or EXIT_REFUSED.
 */
export async function submitKeyExit(
  deps: KeyExitDeps,
  typedIndex: string,
): Promise<void> {
  const { vault } = deps;
  const params = requireParams(deps);
  const key =
    readKeyRecord(vault.store) ??
    refuse(ValidatorKeyErrorCode.NO_KEY, "This install has no validator key");
  const epoch = currentEpoch(params, vault.now());
  const subject = await deps.readSubject(key.pubkey, epoch);
  if (subject.index !== typedIndex) {
    refuse(
      ValidatorKeyErrorCode.EXIT_INDEX_MISMATCH,
      `This key is validator ${subject.index}, not ${typedIndex}`,
    );
  }
  if (!(await deps.confirm(subject, null))) {
    refuse(ValidatorKeyErrorCode.EXIT_DECLINED, "The user declined");
  }
  await deps.broadcast(await signWithKey(vault, key, params, subject.index));
  setExitSentMs(vault.store, key.pubkey, vault.now());
}
