/**
 * The validator an exit is about, as the chain has it, and whether it may
 * exit now (docs/node-architecture-2.0.md 3.5).
 */
import type { BeaconValidator } from "../../bridge/beacon";
import type { BeaconClient } from "../beacon/beaconClient";
import {
  ValidatorKeyError,
  ValidatorKeyErrorCode,
} from "../validatorKeys/validatorKeyError";

const ACTIVE_STATUS = "active_ongoing";
const ADDRESS_CREDENTIALS = /^0x0[12]00{21}([0-9a-f]{40})$/;

/** One beacon server; every read goes to that server only. */
export type ExitReader = Pick<BeaconClient, "validators" | "chainSpec">;

export interface ExitSubject {
  /** Decimal validator index. */
  readonly index: string;
  readonly pubkey: string;
  /** Where the balance goes; null with 0x00 credentials. */
  readonly withdrawalAddress: string | null;
}

interface Answer {
  readonly validator: BeaconValidator | null;
  readonly exitAgeEpochs: number;
}

/** @throws {ValidatorKeyError} Always, with the code. */
export function refuse(code: ValidatorKeyErrorCode, message: string): never {
  throw new ValidatorKeyError(code, message);
}

const identityOf = (validator: BeaconValidator | null): string =>
  validator === null
    ? ""
    : [
        validator.index,
        validator.validator.pubkey,
        validator.validator.withdrawal_credentials,
      ]
        .join()
        .toLowerCase();

async function readFrom(reader: ExitReader, id: string): Promise<Answer> {
  const [found, spec] = await Promise.all([
    reader.validators("head", [id]),
    reader.chainSpec(),
  ]);
  return {
    validator: found[0] ?? null,
    exitAgeEpochs: spec.shardCommitteePeriod,
  };
}

/** One answer is enough, but no two may differ (ruling E2). */
async function readAgreed(
  readers: readonly ExitReader[],
  id: string,
): Promise<Answer> {
  const settled = await Promise.allSettled(
    readers.map((reader) => readFrom(reader, id)),
  );
  const answers = settled.flatMap((s) =>
    s.status === "fulfilled" ? [s.value] : [],
  );
  const [first] = answers;
  if (first === undefined) {
    return refuse(ValidatorKeyErrorCode.EXIT_UNCHECKED, "No server answers");
  }
  const identities = answers.map(({ validator }) => identityOf(validator));
  if (new Set(identities).size > 1) {
    refuse(ValidatorKeyErrorCode.EXIT_UNCHECKED, "The servers disagree");
  }
  return first;
}

/**
 * @param readers - The beacon servers to ask.
 * @param id - The validator's decimal index or 0x public key.
 * @param epoch - The current epoch.
 * @returns The validator, which may exit now.
 * @throws {ValidatorKeyError} EXIT_UNCHECKED when no server answers or two
 *   disagree, EXIT_NOT_ACTIVE unless it is active and not leaving yet,
 *   EXIT_TOO_EARLY before it has been active for SHARD_COMMITTEE_PERIOD.
 */
export async function readExitSubject(
  readers: readonly ExitReader[],
  id: string,
  epoch: number,
): Promise<ExitSubject> {
  const { validator, exitAgeEpochs } = await readAgreed(readers, id);
  if (validator?.status !== ACTIVE_STATUS) {
    return refuse(
      ValidatorKeyErrorCode.EXIT_NOT_ACTIVE,
      `Validator status: ${validator?.status ?? "unknown"}`,
    );
  }
  const pubkey = validator.validator.pubkey.toLowerCase();
  if (validator.index !== id && pubkey !== id.toLowerCase()) {
    refuse(ValidatorKeyErrorCode.EXIT_UNCHECKED, "Another validator answered");
  }
  const firstEpoch =
    Number(validator.validator.activation_epoch) + exitAgeEpochs;
  if (!(epoch >= firstEpoch)) {
    refuse(
      ValidatorKeyErrorCode.EXIT_TOO_EARLY,
      `The first exit epoch is ${firstEpoch}, now it is ${epoch}`,
    );
  }
  const credentials = validator.validator.withdrawal_credentials.toLowerCase();
  const address = ADDRESS_CREDENTIALS.exec(credentials)?.[1];
  return {
    index: validator.index,
    pubkey,
    withdrawalAddress: address === undefined ? null : `0x${address}`,
  };
}
