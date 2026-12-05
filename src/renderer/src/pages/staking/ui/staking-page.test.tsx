import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { StakingSnapshot } from "@/entities/validator";
import { pageStateOf } from "./staking-page";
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
  ValidatorView: () => null,
  useTrackedValidators: () => [],
}));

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
