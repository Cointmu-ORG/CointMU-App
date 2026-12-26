import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NODE_CHANNELS } from "../../bridge/ipc-channels";
import {
  IpcErrorCode,
  NodeBlockReason,
  NodeMode,
  NodeRecoveryStage,
} from "../../bridge/types";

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
const recoveryEvent = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("../geth/process/gethProcess", () => ({
  getNodeRecovery: () =>
    recoveryEvent.current === null
      ? null
      : { getActiveEvent: () => recoveryEvent.current },
  isGethRunning: () => false,
}));
const startup = vi.hoisted(() => ({ isRunning: false }));
vi.mock("../geth/process/nodeStartup", () => ({
  isStartupInProgress: () => startup.isRunning,
  assertNodeStarted: () => {
    if (startup.isRunning) throw new Error("NODE_STARTING");
  },
}));
const AVAILABILITY = vi.hoisted(() => ({
  resources: {
    isEnough: true,
    freeDiskBytes: 1,
    totalRamBytes: 1,
    shortfall: [],
  },
  refusal: { reason: "CHAIN_CONFIG_PENDING" },
}));
vi.mock("../node/nodeModeWiring", () => ({
  switchNodeMode: vi.fn(async () => ({ ok: true })),
  retryFullStart: vi.fn(async () => undefined),
  checkFullModeAvailability: vi.fn(async () => AVAILABILITY),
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
const { switchNodeMode, retryFullStart } =
  await import("../node/nodeModeWiring");
const { registerNodeControlHandlers } = await import("./nodeIpc");

const STORE = { id: "store" } as never;

beforeEach(() => {
  handlers.clear();
  vi.clearAllMocks();
  recoveryEvent.current = null;
  startup.isRunning = false;
  registerNodeControlHandlers(STORE);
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

describe("Retry after a failed full start (R19)", () => {
  it("starts full mode again while light mode runs", async () => {
    recoveryEvent.current = {
      stage: NodeRecoveryStage.BLOCKED,
      reason: NodeBlockReason.FULL_START_FAILED,
    };

    await handlers.get(NODE_CHANNELS.RETRY)?.({});

    expect(retryFullStart).toHaveBeenCalledWith(STORE);
    expect(restartNodeByUser).not.toHaveBeenCalled();
  });
});

describe("node:setMode", () => {
  it("switches with the validated request", async () => {
    const result = await handlers.get(NODE_CHANNELS.SET_MODE)?.(
      {},
      { mode: NodeMode.LIGHT, isConfirmed: true },
    );

    expect(result).toEqual({ ok: true });
    expect(switchNodeMode).toHaveBeenCalledWith(STORE, {
      target: NodeMode.LIGHT,
      isConfirmed: true,
    });
  });

  it("refuses a value that is not a node mode", () => {
    expect(() =>
      handlers.get(NODE_CHANNELS.SET_MODE)?.({}, { mode: "fast" }),
    ).toThrow(TypeError);
    expect(switchNodeMode).not.toHaveBeenCalled();
  });

  it("refuses a confirmation that is not a boolean", () => {
    expect(() =>
      handlers.get(NODE_CHANNELS.SET_MODE)?.(
        {},
        { mode: NodeMode.LIGHT, isConfirmed: "yes" },
      ),
    ).toThrow(TypeError);
  });

  it("refuses a switch while the launch-time startup runs", () => {
    startup.isRunning = true;

    expect(() =>
      handlers.get(NODE_CHANNELS.SET_MODE)?.({}, { mode: NodeMode.FULL }),
    ).toThrow(IpcErrorCode.NODE_STARTING);
  });
});

describe("full mode availability", () => {
  it("answers the resources and the start refusal", async () => {
    const get = handlers.get(NODE_CHANNELS.GET_FULL_MODE_AVAILABILITY);

    expect(await get?.({})).toEqual(AVAILABILITY);
  });
});

describe("full node progress", () => {
  it("answers the progress in full mode and null in light mode", async () => {
    const { setNodeMode } = await import("../network/nodeMode");
    const { fullNodeProgress } = await import("../node/fullNodeProgress");
    const read = (): unknown =>
      handlers.get(NODE_CHANNELS.GET_FULL_PROGRESS)?.({});
    fullNodeProgress.enter("preparing");
    fullNodeProgress.download({
      client: "geth",
      receivedBytes: 1,
      totalBytes: 2,
    });

    setNodeMode(NodeMode.FULL);
    const inFull = read();
    setNodeMode(NodeMode.LIGHT);
    const inLight = read();
    fullNodeProgress.clear();

    expect(inFull).toMatchObject({ step: "downloading" });
    // A chunk of the start the user just left must not show.
    expect(inLight).toBeNull();
  });
});

describe("node mode", () => {
  it("answers the mode main runs now, not the launch one", async () => {
    const { setNodeMode } = await import("../network/nodeMode");
    setNodeMode(NodeMode.FULL);

    const mode = await handlers.get(NODE_CHANNELS.GET_MODE)?.({});
    setNodeMode(NodeMode.LIGHT);

    expect(mode).toBe(NodeMode.FULL);
  });
});
