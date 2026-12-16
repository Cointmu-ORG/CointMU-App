import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { killGethProcess, spawnGethProcess } from "./gethProcess";
import { restartNodeByUser } from "./nodeRestart";
import { restartFullNode } from "../../node/fullStartupWiring";

// The launch-time startup is over unless a test says otherwise.
const startup = vi.hoisted(() => ({ isInProgress: false }));
vi.mock("./nodeStartup", () => ({
  isStartupInProgress: () => startup.isInProgress,
  assertNodeStarted: () => {
    if (startup.isInProgress) throw new Error("NODE_STARTING");
  },
}));

vi.mock("./gethProcess", () => ({
  NODE_RESTART_DELAY_MS: 1000,
  getNodeRecovery: () => null,
  killGethProcess: vi.fn(() => Promise.resolve()),
  spawnGethProcess: vi.fn(() => Promise.resolve()),
}));

const mode = vi.hoisted(() => ({ current: "light" }));
vi.mock("../../network/nodeMode", () => ({
  NodeMode: { LIGHT: "light", FULL: "full" },
  getNodeMode: () => mode.current,
}));
const fullStack = vi.hoisted(() => ({ isStarting: false }));
vi.mock("../../node/fullStartupWiring", () => ({
  restartFullNode: vi.fn(() => Promise.resolve()),
  isFullStackStarting: () => fullStack.isStarting,
}));

const store = {};

describe("restartNodeByUser", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not kill or spawn geth while the launch-time startup runs", async () => {
    startup.isInProgress = true;

    expect(restartNodeByUser(store)).toBe(false);
    await vi.runAllTimersAsync();
    startup.isInProgress = false;

    expect(killGethProcess).not.toHaveBeenCalled();
    expect(spawnGethProcess).not.toHaveBeenCalled();
  });

  it("joins a restart already under way instead of spawning a second geth", async () => {
    expect(restartNodeByUser(store)).toBe(true);
    expect(restartNodeByUser(store)).toBe(true);
    await vi.runAllTimersAsync();

    expect(killGethProcess).toHaveBeenCalledTimes(1);
    expect(spawnGethProcess).toHaveBeenCalledTimes(1);
  });

  it("restarts again once the previous restart has finished", async () => {
    restartNodeByUser(store);
    await vi.runAllTimersAsync();
    restartNodeByUser(store);
    await vi.runAllTimersAsync();

    expect(spawnGethProcess).toHaveBeenCalledTimes(2);
  });

  it("restarts geth and Nimbus together in full mode", async () => {
    mode.current = "full";

    restartNodeByUser(store);
    await vi.runAllTimersAsync();
    mode.current = "light";

    expect(restartFullNode).toHaveBeenCalledWith(store);
    expect(killGethProcess).not.toHaveBeenCalled();
    expect(spawnGethProcess).not.toHaveBeenCalled();
  });

  it("skips a settings restart while a switch to full starts the stack", async () => {
    mode.current = "full";
    fullStack.isStarting = true;

    const isRestarted = restartNodeByUser(store);
    await vi.runAllTimersAsync();
    mode.current = "light";
    fullStack.isStarting = false;

    expect(isRestarted).toBe(false);
    expect(restartFullNode).not.toHaveBeenCalled();
  });
});
