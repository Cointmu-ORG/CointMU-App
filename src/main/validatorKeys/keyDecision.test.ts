import { describe, expect, it } from "vitest";
import { HoldReason, ValidatorKeyState } from "../../bridge/validator-keys";
import {
  decideKey,
  isReleaseWindow,
  MAX_CLEAR_EPOCHS,
  nextClearEpochs,
} from "./keyDecision";
import type { LivenessResult } from "./livenessCheck";

const clear = (rewardsEpoch: number | null, finalizedEpoch = 100) =>
  ({ kind: "clear", rewardsEpoch, finalizedEpoch }) as const;
const LIVE: LivenessResult = { kind: "live", by: "gw-a" };
const UNCHECKED: LivenessResult = { kind: "unchecked", reason: "one gateway" };

describe("nextClearEpochs (L5)", () => {
  it("adds a finalized clear epoch, in order, without doubles", () => {
    expect(nextClearEpochs([97, 99], clear(98))).toEqual([97, 98, 99]);
    expect(nextClearEpochs([97, 98], clear(98))).toEqual([97, 98]);
  });

  it("keeps only the newest", () => {
    const many = Array.from({ length: MAX_CLEAR_EPOCHS }, (_, i) => i + 1);

    expect(nextClearEpochs(many, clear(99))).toEqual([...many.slice(1), 99]);
  });

  it("forgets everything when the key is live", () => {
    expect(nextClearEpochs([97, 98], LIVE)).toEqual([]);
  });

  it.each([
    ["a skipped epoch", clear(null)],
    ["an epoch above the finalized one", clear(101, 100)],
    ["an unchecked result", UNCHECKED],
  ])("adds nothing for %s", (_, result) => {
    expect(nextClearEpochs([97], result)).toEqual([97]);
  });
});

describe("isReleaseWindow", () => {
  it("needs the checked epoch and the two before it", () => {
    expect(isReleaseWindow([96, 97, 98], clear(98))).toBe(true);
    expect(isReleaseWindow([96, 98], clear(98))).toBe(false);
    expect(isReleaseWindow([96, 97, 98], clear(99))).toBe(false);
    expect(isReleaseWindow([96, 97, 98], clear(null))).toBe(false);
    expect(isReleaseWindow([96, 97, 98], LIVE)).toBe(false);
  });
});

describe("decideKey", () => {
  const WINDOW = [96, 97, 98];
  const decide = (
    state: ValidatorKeyState,
    liveness: LivenessResult | null,
    over: { mayLoad?: boolean; clearEpochs?: readonly number[] } = {},
  ) =>
    decideKey({
      state,
      mayLoad: over.mayLoad ?? true,
      liveness,
      clearEpochs: over.clearEpochs ?? WINDOW,
    });
  const { ACTIVE_HERE, HELD, BLOCKED, MOVED_OUT, EXITED } = ValidatorKeyState;

  it.each([
    [ACTIVE_HERE, clear(98), { kind: "keep" }],
    [ACTIVE_HERE, clear(null), { kind: "keep" }],
    [ACTIVE_HERE, { kind: "no-validator" }, { kind: "keep" }],
    [ACTIVE_HERE, LIVE, { kind: "hold", state: BLOCKED, reason: null }],
    [
      ACTIVE_HERE,
      UNCHECKED,
      { kind: "hold", state: HELD, reason: HoldReason.UNCHECKED },
    ],
    [
      ACTIVE_HERE,
      { kind: "exited" },
      { kind: "hold", state: EXITED, reason: null },
    ],
    [HELD, clear(98), { kind: "release" }],
    [HELD, { kind: "no-validator" }, { kind: "release" }],
    [HELD, UNCHECKED, { kind: "wait" }],
    [HELD, LIVE, { kind: "hold", state: BLOCKED, reason: null }],
    [HELD, { kind: "exited" }, { kind: "hold", state: EXITED, reason: null }],
  ] as const)("%s with %o: %o", (state, liveness, decision) => {
    expect(decide(state, liveness as LivenessResult)).toEqual(decision);
  });

  it("keeps a held key while its clear epochs have a gap", () => {
    expect(decide(HELD, clear(98), { clearEpochs: [97, 98] })).toEqual({
      kind: "wait",
    });
  });

  it("keeps a held key before its no-signing epoch, whatever the chain says", () => {
    expect(decide(HELD, clear(98), { mayLoad: false })).toEqual({
      kind: "wait",
    });
  });

  it.each([BLOCKED, MOVED_OUT, EXITED])(
    "never loads a key that is %s",
    (state) => {
      expect(decide(state, clear(98))).toEqual({ kind: "wait" });
    },
  );

  it("holds an active key whose check could not run at all", () => {
    expect(decide(ACTIVE_HERE, null)).toEqual({
      kind: "hold",
      state: HELD,
      reason: HoldReason.UNCHECKED,
    });
  });
});
