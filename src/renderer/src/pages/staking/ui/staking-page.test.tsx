// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StakingSnapshot } from "@/entities/validator";
import { useAppStore } from "@/shared/model";
import { pageStateOf, StakingPage } from "./staking-page";
import {
  StakingError,
  StakingNodeOffline,
  StakingSyncing,
} from "./staking-states.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}(${Object.values(options).join("|")})` : key,
    i18n: { language: "en" },
  }),
}));
vi.mock("@/features/staking-delegate", () => ({
  DelegateView: () => null,
  toAddress: () => null,
}));
vi.mock("@/features/staking-validator", () => ({
  // Shows whether the page wired the pool list into the validator tab.
  ValidatorView: ({ onBrowsePools }: { onBrowsePools: unknown }) =>
    onBrowsePools === null ? "pools-unwired" : "pools-wired",
  useTrackedValidators: () => ["58"],
}));
vi.mock("@/features/validator-keys", () => ({
  ValidatorKeyCard: () => "key-card",
  useValidatorKey: () => ({
    result: { ok: true, value: { key: { pubkey: "0xown" } } },
    reload: () => {},
  }),
}));
const snapshotState = vi.hoisted(() => ({
  value: null as unknown,
  ids: [] as readonly string[],
}));
vi.mock("@/entities/validator", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/entities/validator")>()),
  useStakingSnapshot: (ids: readonly string[]) => {
    snapshotState.ids = ids;
    return { state: snapshotState.value, reload: () => {} };
  },
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type SystemInfo = NonNullable<Window["systemInfo"]>;

const HEAD = {
  headSlot: 724,
  finalizedEpoch: 20,
  justifiedEpoch: 21,
  isSyncing: false,
  isOptimistic: false,
  isElOffline: false,
  syncDistance: 0,
};

const ready = (head: Partial<typeof HEAD> = {}) => ({
  status: "ready" as const,
  snapshot: {
    network: {
      spec: {
        slotDurationMs: 6000,
        slotsPerEpoch: 32,
        ejectionBalanceGwei: "1",
        shardCommitteePeriod: 256,
        minWithdrawabilityDelay: 256,
      },
      head: { ...HEAD, ...head },
      currentEpoch: 22,
    },
    validators: [],
    readAt: 0,
  } satisfies StakingSnapshot,
});

describe("pageStateOf", () => {
  it("puts an unreachable node first", () => {
    expect(pageStateOf(ready(), false)).toBe("offline");
    expect(pageStateOf({ status: "loading" }, false)).toBe("offline");
  });

  it("maps loading, error, syncing and ready", () => {
    expect(pageStateOf({ status: "loading" }, true)).toBe("loading");
    expect(
      pageStateOf({ status: "error", detail: "x", last: null }, true),
    ).toBe("error");
    expect(pageStateOf(ready({ isSyncing: true }), true)).toBe("syncing");
    expect(pageStateOf(ready(), true)).toBe("ready");
  });
});

describe("StakingPage delegation gating", () => {
  let container: HTMLDivElement;
  let unmount: () => void;

  // A client root: zustand gives server rendering only its initial state.
  const render = (isDelegationAvailable: boolean): void => {
    window.systemInfo = {
      isStakingAvailable: true,
      isDelegationAvailable,
    } as SystemInfo;
    snapshotState.value = ready();
    useAppStore.setState({ isConnected: true });
    container = document.createElement("div");
    const root = createRoot(container);
    act(() =>
      root.render(<StakingPage activeWalletAddress={null} accounts={[]} />),
    );
    unmount = () => act(() => root.unmount());
  };

  const tabLabels = (): string[] =>
    [...container.querySelectorAll('[role="tab"]')].map(
      (tab) => tab.textContent ?? "",
    );

  const openValidatorTab = (): void => {
    const tab = [...container.querySelectorAll('[role="tab"]')].find(
      (el) => el.textContent === "staking:tabs.validator",
    );
    act(() => (tab as HTMLButtonElement).click());
  };

  afterEach(() => {
    unmount();
    window.systemInfo = undefined;
  });

  it("hides every way to delegate without a pool registry", () => {
    render(false);

    expect(tabLabels()).not.toContain("staking:tabs.delegate");
    expect(container.textContent).not.toContain("staking:entry.delegateAction");
    expect(container.textContent).toContain(
      "staking:entry.delegateUnavailable",
    );
    openValidatorTab();
    expect(container.textContent).toContain("pools-unwired");
  });

  it("reads this install's validator without following it", () => {
    render(false);

    expect(snapshotState.ids).toEqual(["0xown", "58"]);
  });

  it("keeps delegation where pools exist", () => {
    render(true);

    expect(tabLabels()).toContain("staking:tabs.delegate");
    expect(container.textContent).toContain("staking:entry.delegateAction");
    expect(container.textContent).not.toContain(
      "staking:entry.delegateUnavailable",
    );
    openValidatorTab();
    expect(container.textContent).toContain("pools-wired");
  });
});

describe("shared states", () => {
  it("shows sync progress from the beacon head", () => {
    const html = renderToStaticMarkup(
      <StakingSyncing head={{ ...HEAD, isSyncing: true, syncDistance: 276 }} />,
    );

    expect(html).toContain("72.4");
    expect(html).toContain("staking:state.syncingSlots(724|1,000)");
  });

  it("shows the failure detail and a retry", () => {
    const html = renderToStaticMarkup(
      <StakingError detail="beacon request timed out" onRetry={() => {}} />,
    );

    expect(html).toContain("beacon request timed out");
    expect(html).toContain("staking:state.retry");
  });

  it("says when nothing was read before the node went away", () => {
    const html = renderToStaticMarkup(
      <StakingNodeOffline lastReadAt={null} onRetry={() => {}} />,
    );

    expect(html).toContain("staking:state.offlineNever");
    expect(html).toContain("staking:state.soloOfflineTitle");
  });
});
