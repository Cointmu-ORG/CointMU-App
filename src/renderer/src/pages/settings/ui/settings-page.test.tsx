// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { SettingsPage } from "./settings-page";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: {} }),
}));
vi.mock("@/widgets/settings-panels", () => ({
  GeneralSettings: () => null,
  AppearanceSettings: () => null,
  SecuritySettings: () => null,
  ConnectedSitesSettings: () => null,
  OtherConnectionsSettings: () => null,
  ExternalSourceSettings: () => null,
  AdvancedSettings: () => null,
  AboutSettings: () => null,
  NotificationSettings: () => null,
}));
vi.mock("@/features/error-reporting", () => ({
  ErrorReportingSettings: () => null,
}));
vi.mock("@/features/settings", () => ({
  resetAllSettings: vi.fn(),
  useAppearanceStore: vi.fn(),
}));
vi.mock("@/entities/notification", () => ({ useNotificationStore: vi.fn() }));
vi.mock("@/shared/model", () => ({ useDisplayPrefs: vi.fn() }));
vi.mock("@/shared/api", () => ({
  getAllSettings: async () => ({ general: {}, mining: {} }),
  setSetting: vi.fn(),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("read-only settings page", () => {
  it("offers no node, mining or external miner category", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<SettingsPage />));

    const text = container.textContent ?? "";
    expect(text).toContain("settings:advanced.title");
    expect(text).not.toContain("settings:network.title");
    expect(text).not.toContain("settings:mining.title");
    expect(text).not.toContain("settings:otherConnections.title");
    act(() => root.unmount());
  });
});
