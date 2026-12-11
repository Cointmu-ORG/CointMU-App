// @vitest-environment jsdom
import { act, type JSX } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CloseAction } from "@bridge/setting-values";
import { WindowSettings } from "./window-settings.component";
import { DataMaintenanceSettings } from "./data-maintenance-settings.component";
import { AdvancedSettings } from "./advanced-settings.component";
import { GeneralSettings } from "./general-settings.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/shared/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api")>()),
  getShellCapabilities: vi.fn().mockResolvedValue({ isTraySupported: false }),
}));
vi.mock("@/features/chain-maintenance", () => ({
  ChainResyncDialogs: () => null,
  useChainResync: () => ({ refresh: vi.fn(), info: null, open: vi.fn() }),
  useIsNodeStarting: () => false,
}));
vi.mock("./clear-cache-row.component", () => ({
  ClearCacheRow: () => <div>ClearCacheRow</div>,
}));
vi.mock("./leftover-mining-data-row.component", () => ({
  LeftoverMiningDataRow: () => <div>LeftoverMiningDataRow</div>,
}));
vi.mock("./legacy-chain-data-row.component", () => ({
  LegacyChainDataRow: () => <div>LegacyChainDataRow</div>,
}));
vi.mock("./chain-data-settings.component", () => ({
  ChainDataSettings: () => <div>ChainDataSettings</div>,
}));
vi.mock("./updates-settings.component", () => ({
  UpdatesSettings: () => null,
}));
vi.mock("./troubleshooting-settings.component", () => ({
  TroubleshootingSettings: () => null,
}));
vi.mock("./language-switcher.component", () => ({
  LanguageSwitcher: () => null,
}));
vi.mock("./data-maintenance-settings.component", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("./data-maintenance-settings.component")
  >()),
}));
vi.mock("@/features/settings", () => ({
  LOG_LEVELS: ["info", "debug"],
  useAdvancedStore: (pick: (s: object) => unknown) =>
    pick({
      settings: { logLevel: "info" },
      storage: { datadir: "", dbSize: 0 },
      updateSettings: vi.fn(),
      fetchStorageInfo: vi.fn(),
    }),
}));
vi.mock("@/entities/wallet", () => ({ purgeSecondaryAccounts: vi.fn() }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

async function renderIn(
  nodeMode: "light" | "full",
  element: JSX.Element,
): Promise<string> {
  window.systemInfo = { nodeMode } as typeof window.systemInfo;
  await act(async () => {
    root.render(element);
  });
  return container.textContent ?? "";
}

const PANELS: [string, () => JSX.Element, string, string][] = [
  [
    "Window: the quit-while-busy question (A12)",
    () => (
      <WindowSettings
        closeAction={CloseAction.QUIT}
        confirmQuitWhileBusy
        onUpdate={vi.fn()}
      />
    ),
    "settings:general.confirmQuitTitle",
    "settings:general.window",
  ],
  [
    "Data maintenance: resync from scratch",
    () => <DataMaintenanceSettings />,
    "settings:maintenance.resyncTitle",
    "LeftoverMiningDataRow",
  ],
  [
    "Advanced: the node log level",
    () => <AdvancedSettings />,
    "settings:advanced.logLevelTitle",
    "settings:advanced.storage",
  ],
  [
    "Advanced: the local HTTP RPC row",
    () => <AdvancedSettings />,
    "settings:advanced.httpRpcTitle",
    "settings:advanced.storage",
  ],
  [
    "Advanced: the chain data size row",
    () => <AdvancedSettings />,
    "settings:advanced.dbSizeTitle",
    "settings:advanced.datadirTitle",
  ],
  [
    "General: move chain data",
    () => <GeneralSettings config={{} as never} onUpdate={vi.fn()} />,
    "ChainDataSettings",
    "settings:general.window",
  ],
];

beforeEach(() => {
  window.api = { getRpcPort: vi.fn().mockResolvedValue(8545) } as never;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.systemInfo = undefined;
});

describe("Advanced: the local RPC port read", () => {
  it("is not asked in light mode", async () => {
    await renderIn("light", <AdvancedSettings />);

    expect(window.api.getRpcPort).not.toHaveBeenCalled();
  });

  it("is asked in full mode", async () => {
    await renderIn("full", <AdvancedSettings />);

    expect(window.api.getRpcPort).toHaveBeenCalledTimes(1);
  });
});

describe.each(PANELS)("%s", (_, render, gethOnly, kept) => {
  it("is hidden in light mode; the rest stays", async () => {
    const text = await renderIn("light", render());

    expect(text).not.toContain(gethOnly);
    expect(text).toContain(kept);
  });

  it("is shown in full mode", async () => {
    expect(await renderIn("full", render())).toContain(gethOnly);
  });
});
