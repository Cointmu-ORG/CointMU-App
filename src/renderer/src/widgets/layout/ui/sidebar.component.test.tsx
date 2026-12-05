// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Sidebar } from "./sidebar.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/features/notifications", () => ({ NotificationCenter: () => null }));
vi.mock("@/features/mining", () => ({ usePeerHintKey: () => null }));
vi.mock("@/features/pos-transition", () => ({
  MiningSwitchMarker: () => null,
}));
vi.mock("@/features/settings", () => ({
  useAppearanceStore: (
    select: (s: { sidebarIconColors: boolean }) => unknown,
  ) => select({ sidebarIconColors: false }),
}));
vi.mock("@/shared/model", () => ({
  useAppStore: (
    select: (s: { balance: string; peerCount: number }) => unknown,
  ) => select({ balance: "0.00", peerCount: 3 }),
  useDisplayPrefs: (select: (s: { isPrivacyMode: boolean }) => unknown) =>
    select({ isPrivacyMode: false }),
}));

const DEVNET_CHAIN_ID = 19129;

type SystemInfo = NonNullable<Window["systemInfo"]>;

function renderSidebar(devnetChainId: number | null): string {
  window.systemInfo = { devnetChainId } as SystemInfo;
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

  it("keeps Mining and shows no Staking in a normal session", () => {
    const html = renderSidebar(null);

    expect(html).toContain("sidebar.mining");
    expect(html).not.toContain("sidebar.staking");
  });

  it("shows Staking in place of Mining only in devnet mode", () => {
    const html = renderSidebar(DEVNET_CHAIN_ID);

    expect(html).toContain("sidebar.staking");
    expect(html).not.toContain("sidebar.mining");
  });
});
