// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Sidebar } from "./sidebar.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/features/notifications", () => ({ NotificationCenter: () => null }));
vi.mock("@/features/node-status", () => ({ usePeerHintKey: () => null }));
vi.mock("@/features/settings", () => ({
  useAppearanceStore: (
    select: (s: { sidebarIconColors: boolean }) => unknown,
  ) => select({ sidebarIconColors: false }),
}));
vi.mock("@/shared/model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/model")>()),
  useAppStore: (
    select: (s: { balance: string; peerCount: number }) => unknown,
  ) => select({ balance: "0.00", peerCount: 3 }),
  useDisplayPrefs: (select: (s: { isPrivacyMode: boolean }) => unknown) =>
    select({ isPrivacyMode: false }),
}));

const DEVNET_CHAIN_ID = 19129;

type SystemInfo = NonNullable<Window["systemInfo"]>;

function renderSidebar(
  devnetChainId: number | null,
  isStakingAvailable: boolean,
): string {
  window.systemInfo = { devnetChainId, isStakingAvailable } as SystemInfo;
  return renderToStaticMarkup(
    <Sidebar
      accounts={[]}
      activeWalletAddress={null}
      activeView="dashboard"
      setActiveView={() => {}}
      onLogout={() => {}}
      updateStatus={{ state: "idle" } as never}
    />,
  );
}

describe("Sidebar staking gating", () => {
  afterEach(() => {
    window.systemInfo = undefined;
  });

  it("shows neither Mining nor Staking without beacon gateways or chain params", () => {
    const html = renderSidebar(null, false);

    expect(html).not.toContain("sidebar.mining");
    expect(html).not.toContain("sidebar.staking");
  });

  it("shows Staking on mainnet once staking is available", () => {
    const html = renderSidebar(null, true);

    expect(html).toContain("sidebar.staking");
    expect(html).not.toContain("sidebar.mining");
  });

  it("hides Staking on the devnet while staking is unavailable", () => {
    const html = renderSidebar(DEVNET_CHAIN_ID, false);

    expect(html).not.toContain("sidebar.staking");
  });

  it("shows Staking on the devnet once staking is available", () => {
    const html = renderSidebar(DEVNET_CHAIN_ID, true);

    expect(html).toContain("sidebar.staking");
  });
});
