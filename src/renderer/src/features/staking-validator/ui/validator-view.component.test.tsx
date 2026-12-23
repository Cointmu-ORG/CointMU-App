// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  CredentialType,
  Liveness,
  ValidatorState,
  type StakingSnapshot,
} from "@/entities/validator";
import { useTrackedValidators } from "../model/tracked-validators.store";
import { ValidatorView } from "./validator-view.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}(${Object.values(options).join("|")})` : key,
    i18n: { language: "en" },
  }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const INDEX = "58";

// A low-balance validator, so the warnings offer the switch as well.
const SNAPSHOT: StakingSnapshot = {
  network: {
    spec: {
      slotDurationMs: 6000,
      slotsPerEpoch: 32,
      ejectionBalanceGwei: "16000000000",
      shardCommitteePeriod: 256,
      minWithdrawabilityDelay: 256,
    },
    head: {
      headSlot: 724,
      finalizedEpoch: 20,
      justifiedEpoch: 21,
      isSyncing: false,
      isOptimistic: false,
      isElOffline: false,
      syncDistance: 0,
    },
    currentEpoch: 22,
  },
  validators: [
    {
      view: {
        index: INDEX,
        pubkey: `0x${"ab".repeat(48)}`,
        state: ValidatorState.ACTIVE,
        credentialType: CredentialType.EXECUTION,
        balanceGwei: 16_500_000_000n,
        effectiveBalanceGwei: 16_000_000_000n,
        liveness: Liveness.ONLINE,
        isLowBalance: true,
      },
      performance: {
        epochs: [],
        missedCount: 0,
        totalRewardGwei: 0n,
        idealRewardGwei: 0n,
      },
      activationEpoch: "0",
      exitEpoch: null,
      withdrawableEpoch: null,
      withdrawalAddress: null,
    },
  ],
  readAt: 0,
};

describe("ValidatorView switch to delegation", () => {
  let unmount: () => void = () => {};

  // A client root: zustand gives server rendering only its initial state.
  const render = (onBrowsePools: (() => void) | null): string => {
    useTrackedValidators.setState({ indices: [INDEX] });
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() =>
      root.render(
        <ValidatorView
          snapshot={SNAPSHOT}
          onReload={() => {}}
          onBrowsePools={onBrowsePools}
        />,
      ),
    );
    unmount = () => act(() => root.unmount());
    return container.textContent ?? "";
  };

  afterEach(() => unmount());

  it("offers no switch to delegation without pools", () => {
    const text = render(null);

    expect(text).not.toContain("staking:validator.switch");
    expect(text).toContain("staking:validator.lowBodyNoPools");
    expect(text).not.toContain("staking:validator.lowBody(");
  });

  it("offers the switch where pools exist", () => {
    const text = render(() => {});

    expect(text).toContain("staking:validator.switch");
    expect(text).toContain("staking:validator.lowBody(");
  });
});

describe("ValidatorView with this install's validator", () => {
  const [validator] = SNAPSHOT.validators;
  const PUBKEY = `0x${"ab".repeat(48)}`;

  const render = (
    indices: string[],
    ownPubkey: string | null,
  ): HTMLDivElement => {
    useTrackedValidators.setState({ indices });
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() =>
      root.render(
        <ValidatorView
          snapshot={{
            ...SNAPSHOT,
            validators: [
              {
                ...validator,
                view: { ...validator.view, index: "7", pubkey: "0xcd" },
              },
              validator,
            ],
          }}
          onReload={() => {}}
          onBrowsePools={null}
          ownPubkey={ownPubkey}
          walletExit={({ view }) => `wallet-exit-of-${view.index}`}
        />,
      ),
    );
    onTestFinished(() => act(() => root.unmount()));
    return container;
  };
  const untracks = (container: HTMLDivElement): (string | null)[] =>
    [...container.querySelectorAll("button[aria-label]")]
      .map((button) => button.getAttribute("aria-label"))
      .filter((label) => label?.startsWith("staking:validator.untrack"));

  it("shows it first with a badge, and nothing to unfollow", () => {
    const container = render(["7"], PUBKEY);

    expect(container.textContent).toContain("staking:validator.yours");
    expect(container.textContent).toContain("wallet-exit-of-58");
    expect(container.textContent).toContain("#58");
    expect(untracks(container)).toEqual(["staking:validator.untrack(7)"]);
  });

  it("lists it once when it is followed too", () => {
    const container = render(["58", "7"], PUBKEY);

    expect(untracks(container)).toHaveLength(2);
  });

  it("has no badge for someone else's validator", () => {
    const container = render(["7", "58"], null);

    expect(container.textContent).not.toContain("staking:validator.yours");
    expect(container.textContent).toContain("wallet-exit-of-7");
  });
});
