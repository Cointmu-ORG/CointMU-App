import { describe, expect, it } from "vitest";
import { epochOrNull, exitTimesOf } from "./exit-times";

const READ_AT = 1_800_000_000_000;
const EPOCH_MS = 32 * 6000;
const CURRENT_EPOCH = 300;
const NETWORK = {
  spec: {
    slotDurationMs: 6000,
    slotsPerEpoch: 32,
    ejectionBalanceGwei: "16000000000",
    shardCommitteePeriod: 256,
    minWithdrawabilityDelay: 128,
  },
  head: { headSlot: CURRENT_EPOCH * 32 },
  currentEpoch: CURRENT_EPOCH,
};
const NOT_SET = { exitEpoch: null, withdrawableEpoch: null };

describe("epochOrNull", () => {
  it("reads the far future epoch as not set", () => {
    expect(epochOrNull("18446744073709551615")).toBeNull();
    expect(epochOrNull("0")).toBe(0);
  });
});

describe("exitTimesOf", () => {
  it("says from when a young validator can exit", () => {
    const times = exitTimesOf(
      { ...NOT_SET, activationEpoch: "45" },
      NETWORK,
      READ_AT,
    );

    expect(times.canExit).toBe(false);
    expect(times.earliestExitMs).toBe(READ_AT + EPOCH_MS);
  });

  it("lets it exit from SHARD_COMMITTEE_PERIOD epochs on", () => {
    const times = exitTimesOf(
      { ...NOT_SET, activationEpoch: "44" },
      NETWORK,
      READ_AT,
    );

    expect(times.canExit).toBe(true);
    expect(times.earliestPayoutMs).toBe(READ_AT + 128 * EPOCH_MS);
    expect(times.exitMs).toBeNull();
  });

  it("knows no exit age before the activation is set", () => {
    const times = exitTimesOf(
      { ...NOT_SET, activationEpoch: "18446744073709551615" },
      NETWORK,
      READ_AT,
    );

    expect(times).toMatchObject({ canExit: false, earliestExitMs: null });
  });

  it("turns the chain's exit epochs into times, past ones too", () => {
    const times = exitTimesOf(
      { activationEpoch: "0", exitEpoch: 299, withdrawableEpoch: 427 },
      NETWORK,
      READ_AT,
    );

    expect(times.exitMs).toBe(READ_AT - EPOCH_MS);
    expect(times.withdrawableMs).toBe(READ_AT + 127 * EPOCH_MS);
  });
});
