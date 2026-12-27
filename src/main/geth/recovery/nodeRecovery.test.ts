import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NODE_CHANNELS } from "../../../bridge/ipc-channels";
import {
  NodeBlockReason,
  NodeRecoveryStage,
  SyncStallStep,
} from "../../../bridge/types";
import type { AppStore } from "../../store/appStore";

const send = vi.hoisted(() => vi.fn());
vi.mock("electron", () => ({
  app: { getPath: () => "/tmp/cointmu-node-recovery-test", isPackaged: false },
  BrowserWindow: { getAllWindows: () => [{ webContents: { send } }] },
}));
// The real SDK imports electron itself, past the mock above.
vi.mock("@sentry/electron/main", () => ({
  addBreadcrumb: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  withScope: vi.fn(),
}));

vi.mock("../process/gethProcess", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../process/gethProcess")>()),
  isGethRunning: () => true,
}));
const reregisterStaticPeers = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../bootnode/staticPeers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../bootnode/staticPeers")>()),
  reregisterStaticPeers,
}));
const restartNodeByUser = vi.hoisted(() => vi.fn(() => true));
vi.mock("../process/nodeRestart", () => ({ restartNodeByUser }));

const { createNodeRecovery, ensureNodeRecovery, getSyncStallStep } =
  await import("./nodeRecovery");
const { getNodeRecovery } = await import("../process/gethProcess");
const { fullNodeProgress } = await import("../../node/fullNodeProgress");
const { gethAt, nimbusAt, sampleOf } =
  await import("../../node/nodeSync.fixtures");

const MINUTE_MS = 60_000;

const store = {
  get: () => undefined,
  set: () => undefined,
} as unknown as AppStore;

describe("the stall watchdog of full mode (#261)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    fullNodeProgress.enter("syncing");
    createNodeRecovery(store);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    fullNodeProgress.clear();
    restartNodeByUser.mockClear();
    reregisterStaticPeers.mockClear();
  });

  /** One local check every 12 s, as localNodeWatch does. */
  async function sync(
    minutes: number,
    sampleAt: (check: number) => ReturnType<typeof sampleOf>,
  ): Promise<void> {
    for (let check = 0; check < minutes * 5; check++) {
      fullNodeProgress.sample(sampleAt(check));
      await vi.advanceTimersByTimeAsync(MINUTE_MS / 5);
    }
  }

  const optimistic = nimbusAt(1000, 0, true);

  it("acts on a stuck local geth, although the servers move on", async () => {
    await sync(12, (check) =>
      sampleOf({
        gethSyncing: gethAt(50, 100 + check),
        nimbusSyncing: optimistic,
        gatewayHeadSlot: 1000 + check,
      }),
    );

    expect(reregisterStaticPeers).toHaveBeenCalledTimes(1);
    expect(restartNodeByUser).toHaveBeenCalledTimes(1);
  });

  it("leaves a first snap sync alone while its block stays 0", async () => {
    await sync(60, (check) =>
      sampleOf({
        gethSyncing: gethAt(0, 5000, { syncedAccounts: `0x${check}` }),
        nimbusSyncing: optimistic,
      }),
    );

    expect(getSyncStallStep()).toBeNull();
    expect(restartNodeByUser).not.toHaveBeenCalled();
  });

  it("never restarts a node whose validator can attest", async () => {
    await sync(60, () => sampleOf({ gethSyncing: gethAt(50, 100) }));

    expect(getSyncStallStep()).toBeNull();
    expect(restartNodeByUser).not.toHaveBeenCalled();
  });

  it("restarts once, although a head was verified before the sync ended", async () => {
    const stuck = { gethSyncing: gethAt(50, 100) };

    await sync(15, () => sampleOf({ ...stuck, nimbusSyncing: optimistic }));
    await sync(1, () => sampleOf(stuck));
    await sync(15, () => sampleOf({ ...stuck, nimbusSyncing: optimistic }));

    expect(restartNodeByUser).toHaveBeenCalledTimes(1);
  });

  it("tells the user about a geth that runs but does not answer", async () => {
    await sync(14, () => sampleOf({ gethSyncing: null, gethPeers: null }));
    expect(getSyncStallStep()).toBeNull();

    await sync(2, () => sampleOf({ gethSyncing: null, gethPeers: null }));
    expect(send).toHaveBeenLastCalledWith(
      NODE_CHANNELS.SYNC_STALL,
      SyncStallStep.NO_ANSWER,
    );

    await sync(60, () => sampleOf({ gethSyncing: null, gethPeers: null }));
    expect(getSyncStallStep()).toBe(SyncStallStep.NO_ANSWER);
    expect(reregisterStaticPeers).not.toHaveBeenCalled();
    expect(restartNodeByUser).not.toHaveBeenCalled();

    await sync(1, () => sampleOf());
    expect(getSyncStallStep()).toBeNull();
  });

  it("never restarts because a client does not answer", async () => {
    await sync(30, () =>
      sampleOf({ gethSyncing: null, nimbusSyncing: optimistic }),
    );
    await sync(30, () =>
      sampleOf({ gethSyncing: gethAt(50, 100), nimbusSyncing: null }),
    );

    expect(getSyncStallStep()).toBeNull();
    expect(restartNodeByUser).not.toHaveBeenCalled();
  });
});

describe("ensureNodeRecovery", () => {
  it("lets a full-mode block reach the windows", () => {
    ensureNodeRecovery(store);

    getNodeRecovery()?.blockStart(NodeBlockReason.OFF_CAMPUS_NO_GATEWAY);

    expect(send).toHaveBeenCalledWith(
      NODE_CHANNELS.RECOVERY,
      expect.objectContaining({
        stage: NodeRecoveryStage.BLOCKED,
        reason: NodeBlockReason.OFF_CAMPUS_NO_GATEWAY,
      }),
    );
  });

  it("attaches one recovery however often full mode is entered", () => {
    const first = ensureNodeRecovery(store);

    expect(ensureNodeRecovery(store)).toBe(first);
    expect(getNodeRecovery()).toBe(first);
  });
});
