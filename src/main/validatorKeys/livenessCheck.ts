/**
 * The pre-start liveness check, the primary guard against one key running in
 * two places (docs/node-architecture-2.0.md 3.3 guard 3; phase 14 L2-L4).
 * It reads block data through at least two beacon gateways, never gossip
 * alone and never the local node.
 */

/** Rewards of an epoch exist once its inclusion window (the next epoch) closed. */
const REWARDS_LAG_EPOCHS = 2;
/** Proposals are read from the rewards epoch up to the current one. */
const PROPOSER_EPOCHS_BACK = 2;
/** The gossip liveness signal covers the previous and the current epoch. */
const LIVENESS_EPOCHS_BACK = 1;
const MIN_GATEWAYS = 2;
const GONE_STATUS = /^(exited|withdrawal)_/;

/** The validator as one gateway sees it at head. */
export interface LivenessValidator {
  readonly index: string;
  readonly status: string;
  readonly activationEpoch: number;
  readonly exitEpoch: number;
}

/** One beacon gateway's reads. Each throws when the gateway did not answer. */
export interface LivenessReader {
  readonly id: string;
  finalizedEpoch(): Promise<number>;
  /** @returns null when the chain has no validator with this key. */
  validator(pubkey: string): Promise<LivenessValidator | null>;
  /** @returns The `source` part of the key's attestation reward, in gwei. */
  sourceReward(epoch: number, index: string): Promise<bigint>;
  /** @returns The slots of the epoch where the key is the proposer. */
  proposerSlots(epoch: number, index: string): Promise<readonly number[]>;
  hasBlock(slot: number): Promise<boolean>;
  isLive(epoch: number, index: string): Promise<boolean>;
}

export interface LivenessSubject {
  readonly pubkey: string;
  /** The network's epoch by the clock. */
  readonly currentEpoch: number;
  readonly epochStartMs: (epoch: number) => number;
  /** Epochs that began before this may hold our own activity (L4). */
  readonly notBeforeMs: number;
}

export type LivenessResult =
  | { readonly kind: "no-validator" }
  | { readonly kind: "exited" }
  | { readonly kind: "live"; readonly by: string }
  | { readonly kind: "unchecked"; readonly reason: string }
  | {
      readonly kind: "clear";
      /** The rewards epoch checked; null when it was skipped. */
      readonly rewardsEpoch: number | null;
      /** The lower finalized epoch of the gateways. */
      readonly finalizedEpoch: number;
    };

type GatewayVerdict =
  | { readonly kind: "no-validator" | "exited" | "live" }
  | {
      readonly kind: "clear";
      readonly index: string;
      readonly rewardsEpoch: number | null;
      readonly finalizedEpoch: number;
    }
  | { readonly kind: "failed"; readonly reason: string };

const range = (from: number, to: number): number[] =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

async function hasProposed(
  reader: LivenessReader,
  epoch: number,
  index: string,
): Promise<boolean> {
  const slots = await reader.proposerSlots(epoch, index);
  const blocks = await Promise.all(slots.map((slot) => reader.hasBlock(slot)));
  return blocks.includes(true);
}

/** Every read of one gateway; a missed source vote is a penalty, so `>= 0` is live (L2). */
async function readGateway(
  reader: LivenessReader,
  subject: LivenessSubject,
): Promise<GatewayVerdict> {
  const validator = await reader.validator(subject.pubkey);
  if (validator === null) return { kind: "no-validator" };
  if (GONE_STATUS.test(validator.status)) return { kind: "exited" };
  const { index, activationEpoch, exitEpoch } = validator;
  const now = subject.currentEpoch;
  const counts = (epoch: number): boolean =>
    epoch >= activationEpoch &&
    epoch < exitEpoch &&
    subject.epochStartMs(epoch) >= subject.notBeforeMs;
  const rewardsEpoch = now - REWARDS_LAG_EPOCHS;
  const checked = counts(rewardsEpoch) ? rewardsEpoch : null;
  const [finalizedEpoch, ...signals] = await Promise.all([
    reader.finalizedEpoch(),
    checked === null
      ? false
      : reader.sourceReward(checked, index).then((source) => source >= 0n),
    ...range(now - PROPOSER_EPOCHS_BACK, now)
      .filter(counts)
      .map((epoch) => hasProposed(reader, epoch, index)),
    ...range(now - LIVENESS_EPOCHS_BACK, now)
      .filter(counts)
      .map((epoch) => reader.isLive(epoch, index)),
  ]);
  if (signals.includes(true)) return { kind: "live" };
  return { kind: "clear", index, rewardsEpoch: checked, finalizedEpoch };
}

async function verdictOf(
  reader: LivenessReader,
  subject: LivenessSubject,
): Promise<GatewayVerdict> {
  try {
    return await readGateway(reader, subject);
  } catch (err) {
    return {
      kind: "failed",
      reason: `${reader.id}: ${(err as Error).message}`,
    };
  }
}

/** Two clear verdicts of the same validator, or the reason they do not agree. */
function combineClear(
  verdicts: readonly GatewayVerdict[],
): LivenessResult | null {
  const clear = verdicts.filter((v) => v.kind === "clear");
  if (clear.length !== verdicts.length) return null;
  if (new Set(clear.map((v) => v.index)).size !== 1) {
    return { kind: "unchecked", reason: "the gateways name other indices" };
  }
  return {
    kind: "clear",
    rewardsEpoch: clear[0].rewardsEpoch,
    finalizedEpoch: Math.min(...clear.map((v) => v.finalizedEpoch)),
  };
}

/**
 * @param readers - The beacon gateways; fewer than two never pass.
 * @param subject - The key, the clock and our own last run.
 * @returns live when any gateway shows the key live; else unchecked unless
 *   every gateway answered every read and they agree.
 */
export async function checkKeyLiveness(
  readers: readonly LivenessReader[],
  subject: LivenessSubject,
): Promise<LivenessResult> {
  const verdicts = await Promise.all(readers.map((r) => verdictOf(r, subject)));
  const live = verdicts.findIndex((v) => v.kind === "live");
  if (live >= 0) return { kind: "live", by: readers[live].id };
  if (readers.length < MIN_GATEWAYS) {
    return { kind: "unchecked", reason: "fewer than two gateways" };
  }
  const failed = verdicts.find((v) => v.kind === "failed");
  if (failed !== undefined) return { kind: "unchecked", reason: failed.reason };
  for (const kind of ["no-validator", "exited"] as const) {
    if (verdicts.every((v) => v.kind === kind)) return { kind };
  }
  return (
    combineClear(verdicts) ?? {
      kind: "unchecked",
      reason: "the gateways disagree on the validator",
    }
  );
}
