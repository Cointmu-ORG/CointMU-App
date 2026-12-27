import { describe, expect, it, vi } from "vitest";
import { SyncStallStep } from "../../../bridge/types";
import {
  NO_ANSWER_WINDOW_MS,
  STALL_WINDOW_MS,
  SYNC_POLL_INTERVAL_MS,
  SyncStallWatchdog,
  type SyncProgress,
} from "./syncStallWatchdog";

const STALLED: SyncProgress = {
  state: "behind",
  progressKey: "block 100",
  peers: 2,
};
const HOUR_MS = 3_600_000;

function createHarness() {
  const state = {
    isRunning: true,
    isBusy: false,
    progress: STALLED as SyncProgress | null,
  };
  const steps: (SyncStallStep | null)[] = [];
  const reregisterPeers = vi.fn(async () => {});
  const restartNode = vi.fn(() => true);
  const watchdog = new SyncStallWatchdog({
    isGethRunning: () => state.isRunning,
    isLifecycleBusy: () => state.isBusy,
    readProgress: () => state.progress,
    reregisterPeers,
    restartNode,
    broadcast: (step) => steps.push(step),
  });
  let nowMs = 0;
  /** Polls every interval for `durationMs`, as the timer would. */
  const run = async (durationMs: number): Promise<void> => {
    const endMs = nowMs + durationMs;
    while (nowMs <= endMs) {
      await watchdog.tick(nowMs);
      nowMs += SYNC_POLL_INTERVAL_MS;
    }
  };
  /** The computer sleeps: time passes without a poll. */
  const sleep = (durationMs: number): void => {
    nowMs += durationMs;
  };
  return { watchdog, state, steps, reregisterPeers, restartNode, run, sleep };
}

describe("SyncStallWatchdog", () => {
  it("stays quiet while the head keeps moving", async () => {
    const h = createHarness();
    for (let block = 100; block < 140; block++) {
      h.state.progress = { ...STALLED, progressKey: `block ${block}` };
      await h.run(SYNC_POLL_INTERVAL_MS - 1);
    }
    expect(h.steps).toEqual([]);
  });

  it("escalates one step per window and never resyncs by itself", async () => {
    const h = createHarness();
    await h.run(STALL_WINDOW_MS);
    expect(h.watchdog.getStep()).toBe(SyncStallStep.REREGISTER_PEERS);
    expect(h.reregisterPeers).toHaveBeenCalledTimes(1);
    expect(h.restartNode).not.toHaveBeenCalled();

    await h.run(STALL_WINDOW_MS);
    expect(h.watchdog.getStep()).toBe(SyncStallStep.RESTART_NODE);
    expect(h.restartNode).toHaveBeenCalledTimes(1);

    await h.run(STALL_WINDOW_MS * 3);
    expect(h.steps).toEqual([
      SyncStallStep.REREGISTER_PEERS,
      SyncStallStep.RESTART_NODE,
      SyncStallStep.NEEDS_RESYNC,
    ]);
    expect(h.reregisterPeers).toHaveBeenCalledTimes(1);
    expect(h.restartNode).toHaveBeenCalledTimes(1);
  });

  it("clears the step once the head moves again", async () => {
    const h = createHarness();
    await h.run(STALL_WINDOW_MS);
    h.state.progress = { ...STALLED, progressKey: "block 101" };
    await h.run(0);
    expect(h.steps).toEqual([SyncStallStep.REREGISTER_PEERS, null]);
  });

  it("leaves zero peers to the peer watchdog", async () => {
    const h = createHarness();
    h.state.progress = { ...STALLED, peers: 0 };
    await h.run(STALL_WINDOW_MS * 4);
    expect(h.steps).toEqual([]);
    expect(h.restartNode).not.toHaveBeenCalled();
  });

  it("does nothing on a synced node whose head waits for the next block", async () => {
    const h = createHarness();
    h.state.progress = { state: "ok" };
    await h.run(HOUR_MS);
    expect(h.steps).toEqual([]);
  });

  it("does nothing while geth waits for a target", async () => {
    const h = createHarness();
    h.state.progress = { state: "waiting" };
    await h.run(HOUR_MS);
    expect(h.steps).toEqual([]);
  });

  it("keeps the step while geth waits after the restart", async () => {
    const h = createHarness();
    await h.run(STALL_WINDOW_MS * 2);
    h.state.progress = { state: "waiting" };
    await h.run(STALL_WINDOW_MS * 2);
    expect(h.watchdog.getStep()).toBe(SyncStallStep.RESTART_NODE);

    h.state.progress = STALLED;
    await h.run(STALL_WINDOW_MS + SYNC_POLL_INTERVAL_MS);
    expect(h.watchdog.getStep()).toBe(SyncStallStep.NEEDS_RESYNC);
    expect(h.restartNode).toHaveBeenCalledTimes(1);
  });

  it("restarts once per sync, also when geth moves a little in between", async () => {
    const h = createHarness();
    for (let round = 0; round < 5; round++) {
      h.state.progress = { ...STALLED, progressKey: `block ${round}` };
      await h.run(STALL_WINDOW_MS * 4);
    }
    expect(h.restartNode).toHaveBeenCalledTimes(1);
    expect(h.watchdog.getStep()).toBe(SyncStallStep.NEEDS_RESYNC);
  });

  it("may restart again after the node was in sync", async () => {
    const h = createHarness();
    await h.run(STALL_WINDOW_MS * 2);
    h.state.progress = { state: "ok" };
    await h.run(0);
    h.state.progress = STALLED;
    await h.run(STALL_WINDOW_MS * 2 + SYNC_POLL_INTERVAL_MS);
    expect(h.restartNode).toHaveBeenCalledTimes(2);
  });

  it("never counts a missing answer as a stall", async () => {
    const h = createHarness();
    h.state.progress = null;
    await h.run(HOUR_MS);
    expect(h.steps).toEqual([]);
  });

  it("does not count the time around missing answers", async () => {
    const h = createHarness();
    for (let round = 0; round < 10; round++) {
      h.state.progress = STALLED;
      await h.run(STALL_WINDOW_MS / 2);
      h.state.progress = null;
      await h.run(STALL_WINDOW_MS / 2);
    }
    expect(h.steps).toEqual([]);
  });

  it("does not count the time the computer slept", async () => {
    const h = createHarness();
    await h.run(SYNC_POLL_INTERVAL_MS);
    h.sleep(HOUR_MS);
    await h.run(STALL_WINDOW_MS / 2);
    expect(h.steps).toEqual([]);
  });

  it("yields to recovery or a move: no count, no restart, step cleared", async () => {
    const h = createHarness();
    await h.run(STALL_WINDOW_MS);
    h.state.isBusy = true;
    await h.run(STALL_WINDOW_MS * 4);
    expect(h.watchdog.getStep()).toBeNull();
    expect(h.restartNode).not.toHaveBeenCalled();
  });

  it("pauses while geth restarts, keeping the step", async () => {
    const h = createHarness();
    await h.run(STALL_WINDOW_MS * 2);
    expect(h.watchdog.getStep()).toBe(SyncStallStep.RESTART_NODE);
    h.state.isRunning = false;
    await h.run(STALL_WINDOW_MS * 2);
    expect(h.watchdog.getStep()).toBe(SyncStallStep.RESTART_NODE);
  });
});

describe("SyncStallWatchdog with a geth that runs but does not answer", () => {
  const SILENT: SyncProgress = { state: "silent" };

  function silentHarness() {
    const h = createHarness();
    h.state.progress = SILENT;
    return h;
  }

  it("says so after 15 minutes, and does nothing else", async () => {
    const h = silentHarness();
    await h.run(NO_ANSWER_WINDOW_MS - SYNC_POLL_INTERVAL_MS);
    expect(h.steps).toEqual([]);

    await h.run(HOUR_MS);
    expect(h.steps).toEqual([SyncStallStep.NO_ANSWER]);
    expect(h.reregisterPeers).not.toHaveBeenCalled();
    expect(h.restartNode).not.toHaveBeenCalled();
  });

  it("starts over with every answer", async () => {
    const h = silentHarness();
    for (let round = 0; round < 5; round++) {
      h.state.progress = SILENT;
      await h.run(NO_ANSWER_WINDOW_MS / 2);
      h.state.progress = { state: "waiting" };
      await h.run(0);
    }
    expect(h.steps).toEqual([]);
  });

  it.each<[string, SyncProgress | null]>([
    ["in sync", { state: "ok" }],
    ["waiting", { state: "waiting" }],
    ["behind", STALLED],
    ["starting, with no check yet", null],
  ])("takes it back once the node is %s", async (_state, progress) => {
    const h = silentHarness();
    await h.run(NO_ANSWER_WINDOW_MS);
    h.state.progress = progress;
    await h.run(0);
    expect(h.steps).toEqual([SyncStallStep.NO_ANSWER, null]);
  });

  it("takes it back once geth is stopped", async () => {
    const h = silentHarness();
    await h.run(NO_ANSWER_WINDOW_MS);
    h.state.isRunning = false;
    await h.run(0);
    expect(h.watchdog.getStep()).toBeNull();
  });

  it("does not count the time the computer slept", async () => {
    const h = silentHarness();
    await h.run(SYNC_POLL_INTERVAL_MS);
    h.sleep(HOUR_MS);
    await h.run(NO_ANSWER_WINDOW_MS / 2);
    expect(h.steps).toEqual([]);
  });

  it("does not give a used restart back", async () => {
    const h = createHarness();
    await h.run(STALL_WINDOW_MS * 2);
    h.state.progress = SILENT;
    await h.run(NO_ANSWER_WINDOW_MS + SYNC_POLL_INTERVAL_MS);
    expect(h.watchdog.getStep()).toBe(SyncStallStep.NO_ANSWER);

    h.state.progress = STALLED;
    await h.run(HOUR_MS);
    expect(h.watchdog.getStep()).toBe(SyncStallStep.NEEDS_RESYNC);
    expect(h.restartNode).toHaveBeenCalledTimes(1);
  });
});
