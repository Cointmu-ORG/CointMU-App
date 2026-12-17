import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AccountHeroCard } from "./account-hero-card.component";
import { WalletModals } from "./wallet-modals.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
// Server rendering reads a zustand store's initial state, so the open modal
// comes from a stub.
vi.mock("../model/wallet-ui.store", () => ({
  useWalletUiStore: (select: (state: object) => unknown) =>
    select({ modalState: "SEND", sendLoading: false }),
}));

const NOTICE_KEY = "common:readOnly.sendDisabled";
const ACCOUNT = { address: "0x" + "ab".repeat(20), label: "Main", index: 0 };

describe("read-only wallet", () => {
  it("disables the Send button on the account card and shows the notice", () => {
    const html = renderToStaticMarkup(
      <AccountHeroCard
        activeAccount={ACCOUNT as never}
        balance="1.0"
        copied={false}
        onReceive={vi.fn()}
        onSend={vi.fn()}
        onCopy={vi.fn()}
        onRename={vi.fn()}
      />,
    );

    const end = html.indexOf("wallet:send");
    const sendTag = html.slice(html.lastIndexOf("<button", end), end);
    expect(sendTag).toContain("disabled");
    expect(html).toContain(NOTICE_KEY);
  });

  it("shows the notice instead of the send form if the send modal opens", () => {
    const html = renderToStaticMarkup(
      <WalletModals
        accounts={[ACCOUNT as never]}
        activeAccount={ACCOUNT as never}
        activeWalletAddress={ACCOUNT.address}
        copied={false}
        onClose={vi.fn()}
        onCopy={vi.fn()}
        onImportAccount={vi.fn()}
        onImportKeystore={vi.fn()}
        onUnhideAccount={vi.fn()}
        onDeleteAccount={vi.fn()}
        balances={{}}
      />,
    );

    expect(html).toContain(NOTICE_KEY);
    expect(html).not.toContain('type="password"');
  });
});
