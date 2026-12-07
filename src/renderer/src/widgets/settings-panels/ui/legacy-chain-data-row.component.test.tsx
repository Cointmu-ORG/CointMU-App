// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LegacyChainDataRow } from "./legacy-chain-data-row.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const legacy = vi.hoisted(() => ({
  getLegacyChainDataInfo: vi.fn(),
  deleteLegacyChainData: vi.fn(),
}));
vi.mock("@/features/chain-maintenance", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/chain-maintenance")>()),
  getLegacyChainDataInfo: legacy.getLegacyChainDataInfo,
  deleteLegacyChainData: legacy.deleteLegacyChainData,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const CHAIN_BYTES = 12_884_901_888;
let root: Root;
let container: HTMLDivElement;

async function mount(): Promise<void> {
  await act(async () => {
    root.render(<LegacyChainDataRow isNodeStarting={false} />);
  });
}

async function clickButton(label: string): Promise<void> {
  const button = [...document.body.querySelectorAll("button")].find(
    (b) => b.textContent === label,
  );
  expect(button).toBeDefined();
  await act(async () => button?.click());
}

describe("LegacyChainDataRow", () => {
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    legacy.deleteLegacyChainData.mockResolvedValue(undefined);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it("is hidden when 1.x left no chain data", async () => {
    legacy.getLegacyChainDataInfo.mockResolvedValue({ sizeBytes: 0 });

    await mount();

    expect(container.innerHTML).toBe("");
  });

  it("deletes only after the confirmation, then disappears", async () => {
    legacy.getLegacyChainDataInfo
      .mockResolvedValueOnce({ sizeBytes: CHAIN_BYTES })
      .mockResolvedValue({ sizeBytes: 0 });

    await mount();
    expect(container.textContent).toContain(
      "settings:maintenance.legacyChainTitle",
    );

    await clickButton("settings:maintenance.legacyChainButton");
    expect(document.body.textContent).toContain(
      "settings:maintenance.legacyChainConfirmBody",
    );
    expect(legacy.deleteLegacyChainData).not.toHaveBeenCalled();

    await clickButton("settings:maintenance.legacyChainConfirm");
    expect(legacy.deleteLegacyChainData).toHaveBeenCalledOnce();
    expect(container.innerHTML).toBe("");
  });
});
