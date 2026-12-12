import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: () => "/user-data", isPackaged: false },
  BrowserWindow: { getAllWindows: () => [] },
}));
vi.mock("child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("child_process")>()),
  spawn: vi.fn(),
}));
vi.mock("../../network/nodeMode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../network/nodeMode")>()),
  getNodeMode: () => "full",
}));
vi.mock("./nodeLaunch", () => ({
  resolveNodeLaunch: vi.fn(async () => null),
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
import { NodeBlockReason, NodeRecoveryStage } from "../../../bridge/types";
import { TEST_DEFAULT_ENODES } from "../bootnode/bootnode.fixtures";
import { GethRecovery, type GethRecoveryDeps } from "../recovery/gethRecovery";
import type { AppStore } from "../../store/appStore";
import { resolveNodeLaunch } from "./nodeLaunch";
import {
  attachNodeRecovery,
  spawnGethProcess,
  whenGethReady,
} from "./gethProcess";

// No MAIN_VITE_BOOTNODE_ENODE in tests, and the app ships no fallback list.
const NOTHING_SAVED = { get: () => undefined } as unknown as AppStore;

function recoveryWith(broadcast: GethRecoveryDeps["broadcast"]): GethRecovery {
  return new GethRecovery({
    spawnGeth: vi.fn(),
    stopGeth: vi.fn(),
    hasGethExited: () => true,
    resolveDataDir: () => "/data",
    resolveRpcPort: () => null,
    broadcast,
  });
}

afterEach(() => vi.clearAllMocks());

describe("spawnGethProcess in full mode without bootnodes", () => {
  it("refuses to start geth and tells the user why", async () => {
    const broadcast = vi.fn();
    const recovery = recoveryWith(broadcast);
    attachNodeRecovery(recovery);

    await spawnGethProcess(NOTHING_SAVED);

    expect(resolveNodeLaunch).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
    expect(broadcast).toHaveBeenCalledWith({
      stage: NodeRecoveryStage.BLOCKED,
      reason: NodeBlockReason.NO_BOOTNODES,
    });
    expect(recovery.isRestartSuppressed()).toBe(true);
  });

  it("starts as usual once the user has a bootnode saved", async () => {
    const saved = {
      custom: [{ enode: TEST_DEFAULT_ENODES[0], label: "" }],
      disabled: [],
    };
    const store = {
      get: (key: string) => (key === "network.bootnodes" ? saved : undefined),
    } as unknown as AppStore;
    attachNodeRecovery(recoveryWith(vi.fn()));

    await spawnGethProcess(store);

    expect(resolveNodeLaunch).toHaveBeenCalledWith("geth");
  });
});

describe("whenGethReady", () => {
  it("is false at once when geth was not spawned", async () => {
    attachNodeRecovery(recoveryWith(vi.fn()));
    await spawnGethProcess(NOTHING_SAVED);

    await expect(whenGethReady()).resolves.toBe(false);
  }, 1_000);
});
