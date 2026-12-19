// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AboutSettings } from "./about-settings.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

// The appearance store reads it at import time and jsdom has none.
vi.hoisted(() => {
  window.matchMedia = () =>
    ({
      matches: false,
      addEventListener: () => {},
    }) as unknown as MediaQueryList;
});

const DEVNET_CHAIN_ID = 19129;

describe("AboutSettings (#241)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    window.api = {
      network: {
        getGenesisConfig: async () => ({
          config: { chainId: DEVNET_CHAIN_ID },
        }),
      },
    } as unknown as typeof window.api;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.api = undefined as unknown as typeof window.api;
  });

  it("shows the chain ID of the active profile", async () => {
    await act(async () => root.render(<AboutSettings />));

    expect(container.textContent).toContain(
      `settings:about.chainId${DEVNET_CHAIN_ID}`,
    );
  });
});
