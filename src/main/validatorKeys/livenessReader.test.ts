import { describe, expect, it, vi } from "vitest";
import type { BeaconValidator } from "../../bridge/beacon";
import { beaconLivenessReader, type LivenessClient } from "./livenessReader";

const PUBKEY = `0x${"ab".repeat(48)}`;
const VALIDATOR: BeaconValidator = {
  index: "56",
  balance: "32000000000",
  status: "active_ongoing",
  validator: {
    pubkey: PUBKEY,
    effective_balance: "32000000000",
    slashed: false,
    activation_epoch: "3",
    exit_epoch: "18446744073709551615",
    withdrawable_epoch: "18446744073709551615",
    withdrawal_credentials: "0x01",
  },
};
const REWARD = { head: "0", target: "-561832", inactivity: "0" };

function client(over: Partial<LivenessClient> = {}): LivenessClient {
  return {
    chainHead: vi.fn(async () => ({ finalizedEpoch: 2806 })) as never,
    validators: vi.fn(async () => [VALIDATOR]),
    attestationRewards: vi.fn(async () => ({
      ideal_rewards: [],
      total_rewards: [
        { ...REWARD, source: "1", validator_index: "0" },
        { ...REWARD, source: "-302525", validator_index: "56" },
      ],
    })),
    proposerDuties: vi.fn(async () => [
      { pubkey: PUBKEY, validator_index: "56", slot: "89860" },
      { pubkey: "0x", validator_index: "7", slot: "89861" },
    ]),
    blockExists: vi.fn(async () => true),
    liveness: vi.fn(async () => [{ index: "56", is_live: false }]),
    ...over,
  };
}

describe("beaconLivenessReader", () => {
  it("maps the beacon reads the check needs", async () => {
    const reader = beaconLivenessReader("gw-a", client());

    expect(reader.id).toBe("gw-a");
    expect(await reader.finalizedEpoch()).toBe(2806);
    expect(await reader.validator(PUBKEY)).toEqual({
      index: "56",
      status: "active_ongoing",
      activationEpoch: 3,
      exitEpoch: Number("18446744073709551615"),
    });
    expect(await reader.sourceReward(2805, "56")).toBe(-302_525n);
    expect(await reader.proposerSlots(2808, "56")).toEqual([89860]);
    expect(await reader.isLive(2807, "56")).toBe(false);
    expect(await reader.hasBlock(89860)).toBe(true);
  });

  it("is null for a key the chain does not know", async () => {
    const reader = beaconLivenessReader(
      "gw-a",
      client({ validators: vi.fn(async () => []) }),
    );

    expect(await reader.validator(PUBKEY)).toBeNull();
  });

  it.each([
    [
      "a validator of another key",
      () =>
        beaconLivenessReader(
          "gw",
          client({
            validators: vi.fn(async () => [
              {
                ...VALIDATOR,
                validator: { ...VALIDATOR.validator, pubkey: "0x1" },
              },
            ]),
          }),
        ).validator(PUBKEY),
    ],
    [
      "an activation epoch that is not a count",
      () =>
        beaconLivenessReader(
          "gw",
          client({
            validators: vi.fn(async () => [
              {
                ...VALIDATOR,
                validator: { ...VALIDATOR.validator, activation_epoch: "-1" },
              },
            ]),
          }),
        ).validator(PUBKEY),
    ],
    [
      "a gateway that is still syncing",
      () =>
        beaconLivenessReader(
          "gw",
          client({
            chainHead: vi.fn(async () => ({
              finalizedEpoch: 1715,
              isSyncing: true,
              isOptimistic: true,
            })) as never,
          }),
        ).finalizedEpoch(),
    ],
    [
      "rewards without the index",
      () => beaconLivenessReader("gw", client()).sourceReward(2805, "57"),
    ],
    [
      "a reward that is not an integer",
      () =>
        beaconLivenessReader(
          "gw",
          client({
            attestationRewards: vi.fn(async () => ({
              ideal_rewards: [],
              total_rewards: [
                { ...REWARD, source: "1e3", validator_index: "56" },
              ],
            })),
          }),
        ).sourceReward(2805, "56"),
    ],
    [
      "liveness without the index",
      () => beaconLivenessReader("gw", client()).isLive(2807, "57"),
    ],
  ])("throws for %s", async (_, read) => {
    await expect(read()).rejects.toThrow();
  });
});
