/**
 * What happens to the install's key before Nimbus starts (design 3.3; phase
 * 14 L5, L6): keep it, release it from hold/, hold it, or leave it where it
 * is. Pure: the guard (keyGuard.ts) reads the inputs and acts.
 */
import { HoldReason, ValidatorKeyState } from "../../bridge/validator-keys";
import type { LivenessResult } from "./livenessCheck";

/** Clear rewards epochs kept per key. */
export const MAX_CLEAR_EPOCHS = 8;
/** A held key needs this many clear epochs in a row (doc 3.3, "at least 3"). */
const RELEASE_EPOCHS = 3;

export type KeyDecision =
  /** The active key loads. */
  | { readonly kind: "keep" }
  /** The held key goes back to Nimbus and loads. */
  | { readonly kind: "release" }
  /** The key gets this state and leaves Nimbus's reach. */
  | {
      readonly kind: "hold";
      readonly state: ValidatorKeyState;
      readonly reason: HoldReason | null;
    }
  /** The key stays out; nothing changes. */
  | { readonly kind: "wait" };

export interface KeyDecisionInput {
  readonly state: ValidatorKeyState;
  /** The no-signing epoch (V11) has passed. */
  readonly mayLoad: boolean;
  /** null when the check could not run (no chain parameters). */
  readonly liveness: LivenessResult | null;
  /** After nextClearEpochs with this check. */
  readonly clearEpochs: readonly number[];
}

/**
 * @returns The clear epochs after one check: a finalized clear rewards epoch
 *   is added, a live key forgets them all, anything else changes nothing.
 */
export function nextClearEpochs(
  previous: readonly number[],
  result: LivenessResult,
): readonly number[] {
  if (result.kind === "live") return [];
  if (result.kind !== "clear" || result.rewardsEpoch === null) return previous;
  if (result.rewardsEpoch > result.finalizedEpoch) return previous;
  const epochs = [...new Set([...previous, result.rewardsEpoch])];
  return epochs.sort((a, b) => a - b).slice(-MAX_CLEAR_EPOCHS);
}

/** @returns Whether this check's epoch and the two before it were all clear. */
export function isReleaseWindow(
  clearEpochs: readonly number[],
  result: LivenessResult,
): boolean {
  if (result.kind !== "clear" || result.rewardsEpoch === null) return false;
  const last = result.rewardsEpoch;
  return Array.from({ length: RELEASE_EPOCHS }, (_, i) => last - i).every(
    (epoch) => clearEpochs.includes(epoch),
  );
}

const hold = (
  state: ValidatorKeyState,
  reason: HoldReason | null = null,
): KeyDecision => ({ kind: "hold", state, reason });

function decideHeld(input: KeyDecisionInput): KeyDecision {
  const { liveness } = input;
  if (!input.mayLoad || liveness === null) return { kind: "wait" };
  if (liveness.kind === "live") return hold(ValidatorKeyState.BLOCKED);
  if (liveness.kind === "exited") return hold(ValidatorKeyState.EXITED);
  // No validator yet: no deposit, so nothing it signs can be slashed.
  if (liveness.kind === "no-validator") return { kind: "release" };
  return isReleaseWindow(input.clearEpochs, liveness)
    ? { kind: "release" }
    : { kind: "wait" };
}

function decideActive(input: KeyDecisionInput): KeyDecision {
  const { liveness } = input;
  if (!input.mayLoad) {
    return hold(ValidatorKeyState.HELD, HoldReason.IMPORTED);
  }
  if (liveness === null || liveness.kind === "unchecked") {
    return hold(ValidatorKeyState.HELD, HoldReason.UNCHECKED);
  }
  if (liveness.kind === "live") return hold(ValidatorKeyState.BLOCKED);
  if (liveness.kind === "exited") return hold(ValidatorKeyState.EXITED);
  return { kind: "keep" };
}

/**
 * @param input - See KeyDecisionInput.
 * @returns What the guard does with the key.
 */
export function decideKey(input: KeyDecisionInput): KeyDecision {
  if (input.state === ValidatorKeyState.ACTIVE_HERE) return decideActive(input);
  if (input.state === ValidatorKeyState.HELD) return decideHeld(input);
  return { kind: "wait" };
}
