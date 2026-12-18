import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Sidebar } from "./sidebar.component";

// Some imported stores read window when they load.
vi.hoisted(() => {
  vi.stubGlobal("window", { systemInfo: { version: "1.11.0" } });
});

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/features/notifications", () => ({ NotificationCenter: () => null }));
vi.mock("@/features/settings", () => ({
  useAppearanceStore: (select: (state: object) => unknown) =>
    select({ sidebarIconColors: false }),
}));
vi.mock("@/features/mining", () => ({ usePeerHintKey: () => null }));
vi.mock("@/features/pos-transition", () => ({
  MiningSwitchMarker: () => null,
}));
vi.mock("@/features/servers", () => ({
  ServerStatus: () => <p>server status</p>,
}));

describe("read-only sidebar", () => {
  it("has no Mining item and shows the server status instead of node peers", () => {
    const html = renderToStaticMarkup(
      <Sidebar
        accounts={[]}
        activeWalletAddress={null}
        activeView="dashboard"
        setActiveView={vi.fn()}
        onLogout={vi.fn()}
        updateStatus={{ state: "idle" } as never}
      />,
    );

    expect(html).not.toContain("sidebar.mining");
    expect(html).not.toContain("sidebar.peers");
    expect(html).toContain("server status");
    expect(html).toContain("sidebar.wallet");
  });
});
