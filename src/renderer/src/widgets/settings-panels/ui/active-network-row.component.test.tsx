// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActiveNetworkRow } from "./active-network-row.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

const DEVNET_CHAIN_ID = 19129;

describe("ActiveNetworkRow (#241)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.systemInfo = undefined as unknown as typeof window.systemInfo;
  });

  it("shows the devnet name and chain ID in a devnet session", () => {
    window.systemInfo = {
      devnetChainId: DEVNET_CHAIN_ID,
    } as unknown as typeof window.systemInfo;

    act(() => root.render(<ActiveNetworkRow />));

    expect(container.textContent).toContain(
      "settings:networkSettings.devnetName · chain ID 19129",
    );
    expect(container.textContent).not.toContain("1912 ");
    expect(container.textContent).not.toContain("CointMU Mainnet");
  });

  it("shows the mainnet name and chain ID otherwise", () => {
    act(() => root.render(<ActiveNetworkRow />));

    expect(container.textContent).toContain("CointMU Mainnet · chain ID 1912");
  });
});
