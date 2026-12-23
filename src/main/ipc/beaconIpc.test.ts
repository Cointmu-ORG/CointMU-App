import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

import { ipcMain } from "electron";
import { BEACON_CHANNELS } from "../../bridge/ipc-channels";
import type { BeaconClient } from "../beacon/beaconClient";
import {
  MAX_VALIDATOR_IDS,
  beaconHandlers,
  registerBeaconHandlers,
} from "./beaconIpc";

const PUBKEY = `0x${"ab".repeat(48)}`;

function fakeClient(): BeaconClient {
  const answer = vi.fn(async () => []);
  return {
    slotDurationMs: vi.fn(async () => 6000),
    chainSpec: vi.fn(async () => ({
      slotDurationMs: 6000,
      slotsPerEpoch: 32,
      ejectionBalanceGwei: "16000000000",
      shardCommitteePeriod: 256,
      minWithdrawabilityDelay: 256,
    })),
    chainHead: vi.fn(async () => ({
      headSlot: 1,
      finalizedEpoch: 0,
      justifiedEpoch: 0,
      isSyncing: false,
      isOptimistic: false,
      isElOffline: false,
      syncDistance: 0,
    })),
    validators: answer,
    validatorBalances: answer,
    liveness: answer,
    attestationRewards: vi.fn(async () => ({
      ideal_rewards: [],
      total_rewards: [],
    })),
    syncCommitteeRewards: answer,
    attesterDuties: answer,
    syncDuties: answer,
    proposerDuties: answer,
    activeValidatorCount: vi.fn(async () => 64),
    blockExists: vi.fn(async () => true),
  };
}

describe("beacon IPC input checks", () => {
  it.each([
    ["a path in the state id", ["head/../../keystores", ["0"]]],
    ["an unknown state id", ["latest", ["0"]]],
    ["ids that are not an array", ["head", "0"]],
    ["an id with a path", ["head", ["0/x"]]],
    ["a short pubkey", ["head", ["0xabcd"]]],
    ["too many ids", ["head", Array(MAX_VALIDATOR_IDS + 1).fill("1")]],
  ])("validators rejects %s", async (_name, args) => {
    const client = fakeClient();
    const handle = beaconHandlers(client)[BEACON_CHANNELS.VALIDATORS];

    await expect(handle(...args)).rejects.toThrow(TypeError);
    expect(client.validators).not.toHaveBeenCalled();
  });

  it.each([-1, 1.5, "20", Number.NaN, 2 ** 53])(
    "liveness rejects the epoch %j",
    async (epoch) => {
      const client = fakeClient();
      const handle = beaconHandlers(client)[BEACON_CHANNELS.LIVENESS];

      await expect(handle(epoch, ["0"])).rejects.toThrow(TypeError);
      expect(client.liveness).not.toHaveBeenCalled();
    },
  );

  it("duties take indices only, not pubkeys", async () => {
    const handle =
      beaconHandlers(fakeClient())[BEACON_CHANNELS.ATTESTER_DUTIES];

    await expect(handle(21, [PUBKEY])).rejects.toThrow(TypeError);
  });

  it("passes checked arguments to the client", async () => {
    const client = fakeClient();
    const handlers = beaconHandlers(client);

    await handlers[BEACON_CHANNELS.VALIDATORS]("finalized", ["3", PUBKEY]);
    await handlers[BEACON_CHANNELS.SYNC_COMMITTEE_REWARDS]("head", []);
    await handlers[BEACON_CHANNELS.LIVENESS](20, ["58", "59"]);

    expect(client.validators).toHaveBeenCalledWith("finalized", ["3", PUBKEY]);
    expect(client.syncCommitteeRewards).toHaveBeenCalledWith("head", []);
    expect(client.liveness).toHaveBeenCalledWith(20, ["58", "59"]);
  });
});

describe("active validator count", () => {
  it("answers only the count and ignores renderer arguments", async () => {
    const client = fakeClient();
    const handle =
      beaconHandlers(client)[BEACON_CHANNELS.ACTIVE_VALIDATOR_COUNT];

    expect(await handle("finalized", ["../x"])).toBe(64);
    expect(client.activeValidatorCount).toHaveBeenCalledWith();
  });
});

describe("registerBeaconHandlers", () => {
  it("registers every beacon channel", () => {
    registerBeaconHandlers(fakeClient());

    const registered = vi.mocked(ipcMain.handle).mock.calls.map(([c]) => c);
    expect(registered.sort()).toEqual(Object.values(BEACON_CHANNELS).sort());
  });
});
