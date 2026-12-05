import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Beacon validator indices are decimal uint64; the devnet has 0–63. */
const VALIDATOR_INDEX = /^(0|[1-9]\d{0,19})$/;
/** Keeps each refresh to one batched read per kind. */
export const MAX_TRACKED_VALIDATORS = 16;

interface TrackedValidatorsState {
  /** Decimal indices, in the order they were added. */
  indices: string[];
  /** @returns False when the text is not an index, already tracked, or the list is full. */
  track: (text: string) => boolean;
  untrack: (index: string) => void;
}

/** @returns The text as a validator index, or null. */
export function parseValidatorIndex(text: string): string | null {
  const trimmed = text.trim();
  return VALIDATOR_INDEX.test(trimmed) ? trimmed : null;
}

/**
 * The validators this app follows, by index. Status only: the app never
 * holds validator keys or runs a validator client.
 */
export const useTrackedValidators = create<TrackedValidatorsState>()(
  persist(
    (set, get) => ({
      indices: [],
      track: (text) => {
        const index = parseValidatorIndex(text);
        const { indices } = get();
        if (index === null || indices.includes(index)) return false;
        if (indices.length >= MAX_TRACKED_VALIDATORS) return false;
        set({ indices: [...indices, index] });
        return true;
      },
      untrack: (index) =>
        set({ indices: get().indices.filter((i) => i !== index) }),
    }),
    { name: "cointmu-devnet-tracked-validators" },
  ),
);
