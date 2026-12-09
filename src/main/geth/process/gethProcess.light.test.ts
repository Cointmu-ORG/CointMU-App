import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: () => "/user-data", isPackaged: false },
  BrowserWindow: { getAllWindows: () => [] },
}));
vi.mock("child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("child_process")>()),
  spawn: vi.fn(),
}));
// Without the light-mode guard the spawn verifies the binary, then spawns.
vi.mock("./nodeLaunch", () => ({
  resolveNodeLaunch: vi.fn(async () => ({
    binaryPath: "/nonexistent/geth",
    env: {},
  })),
  resolveSupervisorPath: () => "/nonexistent/node-supervisor.exe",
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
import { resolveNodeLaunch } from "./nodeLaunch";
import { spawnGethProcess } from "./gethProcess";

afterEach(() => setActiveProfile({ ...MAINNET, endpoints: [] }));

describe("spawnGethProcess in light mode", () => {
  it.each([
    ["devnet", DEVNET],
    ["mainnet", MAINNET],
  ])("never starts geth on %s", async (_, profile) => {
    setActiveProfile({ ...profile, endpoints: [] });

    await spawnGethProcess({} as AppStore);

    expect(resolveNodeLaunch).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });
});
