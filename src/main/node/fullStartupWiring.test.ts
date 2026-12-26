import { afterEach, describe, expect, it, vi } from "vitest";
import type { NimbusHandle } from "../nimbus/nimbusProcess";
import { superviseNimbus } from "../nimbus/nimbusSupervision";
import type { AppStore } from "../store/appStore";
import { fullNodeProgress } from "./fullNodeProgress";
import { createFullStartupDeps } from "./fullStartupWiring";

const blockStart = vi.hoisted(() => vi.fn());

vi.mock("electron", () => ({
  app: { getPath: () => "/user-data", getVersion: () => "0.0.0" },
  net: {},
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));
// Its real module loads Electron itself, past the mock above.
vi.mock("@sentry/electron/main", () => ({}));
vi.mock("../nimbus/nimbusSupervision", () => ({ superviseNimbus: vi.fn() }));
vi.mock("../geth/recovery/nodeRecovery", () => ({
  ensureNodeRecovery: () => ({ blockStart }),
}));

afterEach(() => {
  fullNodeProgress.clear();
  vi.restoreAllMocks();
});

describe("a Nimbus that crashed too often", () => {
  it("ends the progress: nothing syncs until the user retries", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const store = { get: () => undefined } as unknown as AppStore;
    fullNodeProgress.enter("syncing");
    createFullStartupDeps(store).onNimbusStarted({} as NimbusHandle);
    const supervision = vi.mocked(superviseNimbus).mock.calls[0]?.[0];

    supervision?.onGiveUp("crashed");

    expect(blockStart).toHaveBeenCalledOnce();
    expect(fullNodeProgress.read()).toBeNull();
  });
});
