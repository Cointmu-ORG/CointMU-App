import { tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NODE_CHANNELS } from "../../bridge/ipc-channels";
import { IpcErrorCode } from "../../bridge/types";

type Handler = (event: unknown, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();
vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: Handler) =>
      handlers.set(channel, handler),
    on: (channel: string, handler: Handler) => handlers.set(channel, handler),
  },
}));
vi.mock("../geth/process/nodeRestart", () => ({ restartNodeByUser: vi.fn() }));
vi.mock("../geth/process/gethProcess", () => ({
  getNodeRecovery: () => null,
  isGethRunning: () => false,
}));
vi.mock("../geth/recovery/nodeRecovery", () => ({
  getSyncStallStep: () => null,
  peerWatchdog: { getHint: () => null },
}));
vi.mock("../app/session", () => ({ isSessionValid: () => true }));
vi.mock("../geth/process/ports", () => ({ getRpcPort: () => 8545 }));
vi.mock("../geth/process/networkConfig", () => ({
  getNetworkId: () => "1912",
  // Not created: the check measures the closest existing folder.
  nodeRoot: () => join(tmpdir(), "cointmu-node-ipc-test", "node"),
}));

const { restartNodeByUser } = await import("../geth/process/nodeRestart");
const { registerNodeControlHandlers, registerNodeStatusHandlers } =
  await import("./nodeIpc");

beforeEach(() => {
  handlers.clear();
  vi.mocked(restartNodeByUser).mockClear();
  registerNodeControlHandlers({} as never);
});

describe("node control in light mode", () => {
  it("refuses the node retry without touching geth", () => {
    const retry = handlers.get(NODE_CHANNELS.RETRY);

    expect(() => retry?.({})).toThrow(IpcErrorCode.LIGHT_MODE);
    expect(restartNodeByUser).not.toHaveBeenCalled();
  });

  it("ignores a node restart request", () => {
    handlers.get("network:restartNode")?.({});

    expect(restartNodeByUser).not.toHaveBeenCalled();
  });
});

describe("full mode availability", () => {
  it("answers the resource check for the node folder and this machine", async () => {
    registerNodeStatusHandlers();
    const get = handlers.get(NODE_CHANNELS.GET_FULL_MODE_AVAILABILITY);

    const check = (await get?.({})) as { totalRamBytes: number };

    expect(check).toMatchObject({
      isEnough: expect.any(Boolean),
      freeDiskBytes: expect.any(Number),
      totalRamBytes: totalmem(),
    });
  });
});
