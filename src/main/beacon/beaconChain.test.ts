import { describe, expect, it, vi } from "vitest";
import { BeaconError, createBeaconClient } from "./beaconClient";
import { chainSpecFrom } from "./beaconChain";

const BASE = "http://192.0.2.7:8587";
const ANSWERS: Record<string, unknown> = {
  "/eth/v1/beacon/headers/head": {
    data: { root: "0x00", header: { message: { slot: "8353" } } },
  },
  "/eth/v1/beacon/states/head/finality_checkpoints": {
    data: {
      previous_justified: { epoch: "259" },
      current_justified: { epoch: "260" },
      finalized: { epoch: "259" },
    },
  },
  "/eth/v1/node/syncing": {
    data: {
      head_slot: "8353",
      sync_distance: "0",
      is_syncing: false,
      is_optimistic: false,
      el_offline: true,
    },
  },
};

function routedFetch(answers: Record<string, unknown>) {
  return vi.fn(async (url: string | URL | Request) =>
    Response.json(answers[String(url).slice(BASE.length)] ?? {}, {
      status: 200,
    }),
  );
}

describe("beacon chain head", () => {
  it("joins head slot, finality and sync state", async () => {
    const head = await createBeaconClient(
      BASE,
      routedFetch(ANSWERS),
    ).chainHead();

    expect(head).toEqual({
      headSlot: 8353,
      finalizedEpoch: 259,
      justifiedEpoch: 260,
      isSyncing: false,
      isOptimistic: false,
      isElOffline: true,
      syncDistance: 0,
    });
  });

  it("reads a node without el_offline as connected", async () => {
    const syncing = {
      data: { head_slot: "1", sync_distance: "4", is_syncing: true },
    };
    const head = await createBeaconClient(
      BASE,
      routedFetch({ ...ANSWERS, "/eth/v1/node/syncing": syncing }),
    ).chainHead();

    expect(head).toMatchObject({ isSyncing: true, isElOffline: false });
    expect(head.syncDistance).toBe(4);
  });

  it.each([
    ["a negative slot", "-1"],
    ["a hex slot", "0x10"],
    ["an unsafe slot", "9007199254740993"],
  ])("rejects %s", async (_name, slot) => {
    const header = { data: { header: { message: { slot } } } };
    const client = createBeaconClient(
      BASE,
      routedFetch({ ...ANSWERS, "/eth/v1/beacon/headers/head": header }),
    );

    await expect(client.chainHead()).rejects.toThrow(BeaconError);
  });
});

describe("chainSpecFrom", () => {
  it("reads slot length, epoch length and ejection balance", () => {
    expect(
      chainSpecFrom({
        SECONDS_PER_SLOT: "6",
        SLOTS_PER_EPOCH: "32",
        EJECTION_BALANCE: "16000000000",
        SHARD_COMMITTEE_PERIOD: "256",
        MIN_VALIDATOR_WITHDRAWABILITY_DELAY: "128",
      }),
    ).toEqual({
      slotDurationMs: 6000,
      slotsPerEpoch: 32,
      ejectionBalanceGwei: "16000000000",
      shardCommitteePeriod: 256,
      minWithdrawabilityDelay: 128,
    });
  });

  it.each([
    ["no epoch length", { SLOTS_PER_EPOCH: undefined }],
    ["no ejection balance", { EJECTION_BALANCE: undefined }],
    ["a non-decimal ejection balance", { EJECTION_BALANCE: "x" }],
    ["no exit age", { SHARD_COMMITTEE_PERIOD: undefined }],
    ["no withdrawal delay", { MIN_VALIDATOR_WITHDRAWABILITY_DELAY: undefined }],
  ])("rejects a spec with %s", (_name, change) => {
    const spec = {
      SECONDS_PER_SLOT: "6",
      SLOTS_PER_EPOCH: "32",
      EJECTION_BALANCE: "1",
      SHARD_COMMITTEE_PERIOD: "256",
      MIN_VALIDATOR_WITHDRAWABILITY_DELAY: "256",
    };
    expect(() => chainSpecFrom(spec)).not.toThrow();
    expect(() => chainSpecFrom({ ...spec, ...change })).toThrow(BeaconError);
  });
});
