import { describe, expect, it, vi } from "vitest";
import type { BeaconApi, BeaconValidator } from "@bridge/beacon";
import {
  CredentialType,
  Liveness,
  ValidatorState,
} from "../model/validator-status";
import {
  REWARD_EPOCHS,
  fetchStakingNetwork,
  fetchValidatorSnapshots,
  withdrawalAddressOf,
} from "./validator-snapshot.service";

const ADDRESS = "8f3a00000000000000000000000000000000091c";
const credentials = (prefix: string) => `${prefix}${"0".repeat(22)}${ADDRESS}`;

function validator(index: string, prefix = "0x01"): BeaconValidator {
  return {
    index,
    balance: "32000002784",
    status: "active_ongoing",
    validator: {
      pubkey: `0x${"ab".repeat(48)}`,
      effective_balance: "32000000000",
      slashed: false,
      activation_epoch: "0",
      exit_epoch: "18446744073709551615",
      withdrawal_credentials: credentials(prefix),
    },
  };
}

function fakeApi(): BeaconApi {
  const prunedBefore = 258;
  return {
    slotDurationMs: vi.fn(async () => 6000),
    chainSpec: vi.fn(async () => ({
      slotDurationMs: 6000,
      slotsPerEpoch: 32,
      ejectionBalanceGwei: "16000000000",
    })),
    chainHead: vi.fn(async () => ({
      headSlot: 8_353,
      finalizedEpoch: 259,
      justifiedEpoch: 260,
      isSyncing: false,
      isOptimistic: false,
      isElOffline: false,
      syncDistance: 0,
    })),
    validators: vi.fn(async () => [validator("60", "0x02"), validator("58")]),
    validatorBalances: vi.fn(),
    liveness: vi.fn(async () => [
      { index: "58", is_live: false },
      { index: "60", is_live: true },
    ]),
    attestationRewards: vi.fn(async (epoch: number) => {
      if (epoch < prunedBefore) throw new Error("pruned");
      return {
        ideal_rewards: [],
        total_rewards: [
          { validator_index: "58", head: "0", target: "-5", source: "-3" },
          { validator_index: "60", head: "1", target: "2", source: "3" },
        ],
      };
    }),
    syncCommitteeRewards: vi.fn(),
    attesterDuties: vi.fn(),
    syncDuties: vi.fn(),
    proposerDuties: vi.fn(),
    activeValidatorCount: vi.fn(),
  };
}

describe("fetchStakingNetwork", () => {
  it("derives the current epoch from the head slot and spec", async () => {
    const network = await fetchStakingNetwork(fakeApi());

    expect(network.currentEpoch).toBe(261);
    expect(network.head.finalizedEpoch).toBe(259);
  });
});

describe("fetchValidatorSnapshots", () => {
  it("maps 58 offline and 60 compounding, sorted by index", async () => {
    const api = fakeApi();
    const network = await fetchStakingNetwork(api);

    const [v58, v60] = await fetchValidatorSnapshots(
      ["58", "60"],
      network,
      api,
    );

    expect(v58.view).toMatchObject({
      index: "58",
      state: ValidatorState.ACTIVE,
      liveness: Liveness.OFFLINE,
    });
    expect(v58.performance.missedCount).toBe(2);
    expect(v60.view.credentialType).toBe(CredentialType.COMPOUNDING);
    expect(v60.withdrawalAddress).toBe(`0x${ADDRESS}`);
  });

  it("asks liveness for the last epoch and skips pruned reward epochs", async () => {
    const api = fakeApi();
    const network = await fetchStakingNetwork(api);

    const [v58] = await fetchValidatorSnapshots(["58"], network, api);

    expect(api.liveness).toHaveBeenCalledWith(260, ["58"]);
    expect(api.attestationRewards).toHaveBeenCalledTimes(REWARD_EPOCHS);
    expect(v58.performance.epochs.map((e) => e.epoch)).toEqual([259, 258]);
  });

  it("reads nothing for no validators", async () => {
    const api = fakeApi();

    expect(
      await fetchValidatorSnapshots([], await fetchStakingNetwork(api), api),
    ).toEqual([]);
    expect(api.validators).not.toHaveBeenCalled();
  });
});

describe("withdrawalAddressOf", () => {
  it("has no address for BLS credentials", () => {
    expect(withdrawalAddressOf(credentials("0x00"))).toBeNull();
  });
});
