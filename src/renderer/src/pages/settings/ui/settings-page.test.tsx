// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: {} }),
}));
vi.mock("@/widgets/settings-panels", () => {
  const panel = (name: string) => () => <div>{name}</div>;
  return {
    GeneralSettings: panel("GeneralSettings"),
    AppearanceSettings: panel("AppearanceSettings"),
    NetworkSettings: panel("NetworkSettings"),
    SecuritySettings: panel("SecuritySettings"),
    ConnectedSitesSettings: panel("ConnectedSitesSettings"),
    ExternalSourceSettings: panel("ExternalSourceSettings"),
    AdvancedSettings: panel("AdvancedSettings"),
    AboutSettings: panel("AboutSettings"),
    NotificationSettings: panel("NotificationSettings"),
  };
});
vi.mock("@/features/error-reporting", () => ({
  ErrorReportingSettings: () => null,
}));
vi.mock("@/features/settings", () => ({ resetAllSettings: vi.fn() }));
vi.mock("@/shared/api", () => ({
  getAllSettings: vi.fn().mockResolvedValue({ general: {}, network: {} }),
  setSetting: vi.fn(),
}));

const { SettingsPage } = await import("./settings-page");

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

async function renderIn(nodeMode: "light" | "full"): Promise<void> {
  window.systemInfo = { nodeMode } as typeof window.systemInfo;
  await act(async () => {
    root.render(<SettingsPage initialCategory="network" />);
  });
}

const categoryLabels = (): string[] =>
  [...container.querySelectorAll("button")].map((b) => b.textContent ?? "");

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.systemInfo = undefined;
});

describe("SettingsPage node mode", () => {
  it("has no Network category in light mode, even when asked for", async () => {
    await renderIn("light");

    expect(categoryLabels()).not.toContain("settings:network.title");
    expect(container.textContent).not.toContain("NetworkSettings");
    expect(container.textContent).toContain("GeneralSettings");
  });

  it("shows the Network category in full mode", async () => {
    await renderIn("full");

    expect(categoryLabels()).toContain("settings:network.title");
    expect(container.textContent).toContain("NetworkSettings");
  });
});
