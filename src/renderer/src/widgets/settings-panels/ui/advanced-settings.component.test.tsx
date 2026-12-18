import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AdvancedSettings } from "./advanced-settings.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/entities/wallet", () => ({ purgeSecondaryAccounts: vi.fn() }));
vi.mock("@/shared/ui", () => ({ CustomDropdown: () => null }));
vi.mock("@/shared/lib", () => ({ LOG_LEVEL_LABEL_KEYS: {} }));
vi.mock("@/features/settings", () => ({
  LOG_LEVELS: [],
  useAdvancedStore: (select: (state: object) => unknown) =>
    select({
      settings: { logLevel: "info" },
      storage: { datadir: "", dbSize: 0 },
      updateSettings: vi.fn(),
      fetchStorageInfo: vi.fn(),
    }),
}));

describe("read-only advanced settings", () => {
  it("has no node log level, and still shows where the chain data is", () => {
    const html = renderToStaticMarkup(<AdvancedSettings />);

    expect(html).not.toContain("settings:advanced.logLevelTitle");
    expect(html).toContain("settings:advanced.datadirTitle");
  });
});
