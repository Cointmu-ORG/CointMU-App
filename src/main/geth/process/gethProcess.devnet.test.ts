import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: () => "/user-data", isPackaged: false },
  BrowserWindow: { getAllWindows: () => [] },
}));
vi.mock("child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("child_process")>()),
  spawn: vi.fn(),
}));
// A missing binary: without the devnet guard the spawn reads it, then stops.
vi.mock("./gethInit", () => ({
  resolveGethLaunch: vi.fn(async () => ({
    binaryPath: "/nonexistent/geth",
    env: {},
  })),
}));
vi.mock("../../explorerIndex/explorerIndexService", () => ({
  startExplorerIndex: vi.fn(),
  stopExplorerIndex: vi.fn(),
}));
vi.mock("../../diagnostics/logging", () => ({ gethLog: { info: vi.fn() } }));
vi.mock("../../diagnostics/gethReporting", () => ({
  recordGethLine: vi.fn(),
  reportBootnodeConfigProblem: vi.fn(),
  reportBootnodeSource: vi.fn(),
}));

import { spawn } from "child_process";
import { setActiveProfile } from "../../network/activeNetwork";
import { DEVNET, MAINNET } from "../../network/networkProfiles";
import type { AppStore } from "../../store/appStore";
import { resolveGethLaunch } from "./gethInit";
import { spawnGethProcess } from "./gethProcess";

afterEach(() => setActiveProfile({ ...MAINNET, endpoints: [] }));

describe("spawnGethProcess in devnet mode", () => {
  it("never starts the bundled geth", async () => {
    // A QA build: the devnet profile, and no dev-run env endpoint.
    setActiveProfile({ ...DEVNET, endpoints: [] });

    await spawnGethProcess({} as AppStore);

    expect(resolveGethLaunch).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });
});
