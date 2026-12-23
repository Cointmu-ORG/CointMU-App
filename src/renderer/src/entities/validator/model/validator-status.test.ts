import { describe, expect, it } from "vitest";
import type { BeaconAttestationRewards, BeaconValidator } from "@bridge/beacon";
import {
  CredentialType,
  Liveness,
  ValidatorState,
  credentialTypeOf,
  toValidatorView,
  validatorStateOf,
} from "./validator-status";
import { offlineCostGwei, performanceOf } from "./validator-performance";

const EJECTION = 16_000_000_000n;
const SPEC = { ejectionBalanceGwei: "16000000000" };
const FAR_FUTURE = "18446744073709551615";

function validator(
  index: string,
  overrides: Partial<{
    status: string;
    balance: string;
    effective: string;
    slashed: boolean;
    credentials: string;
  }> = {},
): BeaconValidator {
  return {
    index,
    balance: overrides.balance ?? "32000002784",
    status: overrides.status ?? "active_ongoing",
    validator: {
      pubkey: `0x${"ab".repeat(48)}`,
      effective_balance: overrides.effective ?? "32000000000",
      slashed: overrides.slashed ?? false,
      activation_epoch: "0",
      exit_epoch: FAR_FUTURE,
      withdrawable_epoch: FAR_FUTURE,
      withdrawal_credentials: overrides.credentials ?? `0x01${"0".repeat(62)}`,
    },
  };
}

describe("validatorStateOf", () => {
  it.each([
    ["pending_initialized", ValidatorState.PENDING],
    ["pending_queued", ValidatorState.PENDING],
    ["active_ongoing", ValidatorState.ACTIVE],
    ["active_exiting", ValidatorState.EXITING],
    ["active_slashed", ValidatorState.SLASHED],
    ["exited_slashed", ValidatorState.SLASHED],
    ["exited_unslashed", ValidatorState.EXITED],
    ["withdrawal_possible", ValidatorState.WITHDRAWABLE],
    ["withdrawal_done", ValidatorState.WITHDRAWN],
  ])("maps %s to %s", (status, expected) => {
    expect(validatorStateOf(validator("1", { status }), EJECTION)).toBe(
      expected,
    );
  });

  it("reads an exit at the ejection balance as ejected", () => {
    const ejected = validator("1", {
      status: "exited_unslashed",
      effective: "16000000000",
    });

    expect(validatorStateOf(ejected, EJECTION)).toBe(ValidatorState.EJECTED);
  });

  it("reads an ejected validator that was paid out as withdrawn", () => {
    const paid = validator("1", {
      status: "withdrawal_done",
      effective: "16000000000",
    });

    expect(validatorStateOf(paid, EJECTION)).toBe(ValidatorState.WITHDRAWN);
  });

  it("lets the slashed flag win over an exiting status", () => {
    const v = validator("1", { status: "active_exiting", slashed: true });

    expect(validatorStateOf(v, EJECTION)).toBe(ValidatorState.SLASHED);
  });
});

describe("toValidatorView", () => {
  it("marks devnet validators 60-63 as compounding (0x02)", () => {
    const v = validator("60", { credentials: `0x02${"0".repeat(62)}` });

    expect(toValidatorView(v, true, SPEC).credentialType).toBe(
      CredentialType.COMPOUNDING,
    );
  });

  it("shows an active validator that missed the last epoch as offline", () => {
    expect(toValidatorView(validator("58"), false, SPEC).liveness).toBe(
      Liveness.OFFLINE,
    );
    expect(toValidatorView(validator("0"), true, SPEC).liveness).toBe(
      Liveness.ONLINE,
    );
  });

  it("does not guess liveness for a pending validator", () => {
    const pending = validator("5", { status: "pending_queued" });

    expect(toValidatorView(pending, false, SPEC).liveness).toBe(
      Liveness.UNKNOWN,
    );
  });

  it("warns at 24 CMU or less, not above", () => {
    const at = validator("1", { balance: "24000000000" });
    const above = validator("1", { balance: "24000000001" });

    expect(toValidatorView(at, true, SPEC).isLowBalance).toBe(true);
    expect(toValidatorView(above, true, SPEC).isLowBalance).toBe(false);
  });

  it.each(["0x", "0x03ab", ""])("reads credentials %j as unknown", (c) => {
    expect(credentialTypeOf(c)).toBe(CredentialType.UNKNOWN);
  });
});

function rewards(
  rows: readonly [string, string, string, string][],
): BeaconAttestationRewards {
  return {
    ideal_rewards: [
      {
        effective_balance: "32000000000",
        head: "283698",
        target: "563205",
        source: "303264",
      },
    ],
    total_rewards: rows.map(([validator_index, head, target, source]) => ({
      validator_index,
      head,
      target,
      source,
    })),
  };
}

describe("performanceOf", () => {
  const ON = ["58", "283698", "563205", "303264"] as const;
  const MISSED = ["58", "0", "-581373", "-313047"] as const;
  const epochs = [
    { epoch: 259, rewards: rewards([[...ON]]) },
    { epoch: 261, rewards: rewards([[...MISSED]]) },
    { epoch: 260, rewards: rewards([[...MISSED]]) },
  ];

  it("lists epochs newest first and counts misses", () => {
    const perf = performanceOf(epochs, "58", 32_000_000_000n);

    expect(perf.epochs.map((e) => e.epoch)).toEqual([261, 260, 259]);
    expect(perf.missedCount).toBe(2);
    expect(perf.idealRewardGwei).toBe(1_150_167n);
    expect(perf.totalRewardGwei).toBe(1_150_167n - 2n * 894_420n);
  });

  it("costs the forgone ideal reward plus the penalty per missed epoch", () => {
    const perf = performanceOf(epochs, "58", 32_000_000_000n);

    expect(offlineCostGwei(perf)).toBe(2n * (1_150_167n + 894_420n));
  });

  it("skips epochs that do not list the validator", () => {
    const perf = performanceOf(epochs, "7", 32_000_000_000n);

    expect(perf.epochs).toEqual([]);
    expect(offlineCostGwei(perf)).toBe(0n);
  });
});
