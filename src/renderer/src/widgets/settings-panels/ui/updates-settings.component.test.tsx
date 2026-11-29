import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { useIsManualInstallBuild } from "@/shared/lib";
import { UpdatesSettings } from "./updates-settings.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/features/settings", () => ({
  useStoredSetting: (_key: string, fallback: unknown) => [fallback, vi.fn()],
}));
vi.mock("@/shared/lib", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib")>()),
  useIsManualInstallBuild: vi.fn(),
}));

describe("UpdatesSettings", () => {
  beforeEach(() => vi.mocked(useIsManualInstallBuild).mockReset());

  it("offers the check and the install modes where updates install themselves", () => {
    vi.mocked(useIsManualInstallBuild).mockReturnValue(false);

    const html = renderToStaticMarkup(<UpdatesSettings />);

    expect(html).toContain("settings:general.autoCheckTitle");
    expect(html).toContain("settings:general.installModeTitle");
    expect(html).toContain("settings:general.installOnQuit");
  });

  it("offers only the check on a build that installs updates by hand", () => {
    vi.mocked(useIsManualInstallBuild).mockReturnValue(true);

    const html = renderToStaticMarkup(<UpdatesSettings />);

    expect(html).toContain("settings:general.autoCheckTitle");
    expect(html).not.toContain("settings:general.installModeTitle");
    expect(html).not.toContain("settings:general.installOnQuit");
  });
});
