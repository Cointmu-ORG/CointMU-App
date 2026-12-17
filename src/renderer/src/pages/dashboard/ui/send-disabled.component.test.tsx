import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DashboardHeader } from "./dashboard-header.component";
import { WalletOverviewCard } from "./wallet-overview-card.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/features/wallet", () => ({ TokenIcon: () => null }));

const NOTICE_KEY = "common:readOnly.sendDisabled";

/** @returns The opening tag of the button whose label is the given key. */
function buttonTag(html: string, labelKey: string): string {
  const end = html.indexOf(labelKey);
  const start = html.lastIndexOf("<button", end);
  return html.slice(start, html.indexOf(">", start) + 1);
}

describe("read-only dashboard", () => {
  it("disables the header Send button and says why", () => {
    const html = renderToStaticMarkup(
      <DashboardHeader isConnected onReceive={vi.fn()} onSend={vi.fn()} />,
    );

    const send = buttonTag(html, "dashboard:header.send");
    expect(send).toContain("disabled");
    expect(send).toContain(`title="${NOTICE_KEY}"`);
  });

  it("disables the wallet card Send button, shows the notice and has no mining action", () => {
    const html = renderToStaticMarkup(
      <WalletOverviewCard
        balance="1.0"
        abbrAddress="0x1234...abcd"
        activeWalletAddress="0x1234"
        walletLabel="Main"
        onSend={vi.fn()}
        onReceive={vi.fn()}
      />,
    );

    expect(buttonTag(html, "dashboard:walletOverview.send")).toContain(
      "disabled",
    );
    expect(html).toContain(NOTICE_KEY);
    expect(html).not.toContain("dashboard:walletOverview.miningLive");
  });
});
