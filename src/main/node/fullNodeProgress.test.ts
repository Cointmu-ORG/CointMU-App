import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ClientSyncState,
  type DownloadProgress,
  type NodeSync,
} from "../../bridge/node-progress";
import { createFullNodeProgress } from "./fullNodeProgress";
import { gethAt, nimbusAt, sampleOf } from "./nodeSync.fixtures";

vi.mock("electron", () => ({ app: {}, net: {} }));

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

let nowMs: number;
let progress: ReturnType<typeof createFullNodeProgress>;

beforeEach(() => {
  nowMs = 0;
  progress = createFullNodeProgress(() => nowMs);
});

const chunk = (receivedBytes: number): DownloadProgress => ({
  client: "geth",
  receivedBytes,
  totalBytes: 100,
});

/** The two sync lines now; fails when the step is another one. */
function sync(): NodeSync {
  const state = progress.read();
  if (state?.step !== "syncing" || state.sync === null) {
    expect.fail(`no sync lines: ${JSON.stringify(state)}`);
  }
  return state.sync;
}

describe("the start steps", () => {
  it("reads null before a start and after a clear", () => {
    expect(progress.read()).toBeNull();
    progress.enter("preparing");
    expect(progress.read()).toEqual({ step: "preparing" });
    progress.clear();
    expect(progress.read()).toBeNull();
  });

  it("says that a start step takes long after 60 s", () => {
    progress.enter("starting-geth");
    nowMs = 59 * SECOND;
    expect(progress.read()).toEqual({
      step: "starting-geth",
      isStalled: false,
    });
    nowMs = 60 * SECOND;
    expect(progress.read()).toEqual({ step: "starting-geth", isStalled: true });

    progress.enter("starting-nimbus");
    expect(progress.read()).toEqual({
      step: "starting-nimbus",
      isStalled: false,
    });
  });

  it("has no sync numbers until the first check", () => {
    progress.enter("syncing");

    expect(progress.read()).toEqual({ step: "syncing", sync: null });
  });

  it("ignores a check that ends during a restart", () => {
    progress.enter("syncing");
    progress.sample(sampleOf());
    progress.enter("starting-geth");
    progress.sample(sampleOf());

    expect(progress.read()?.step).toBe("starting-geth");
    expect(progress.lastSample()).toBeNull();
  });

  it("keeps the last check, also once ready, until the next start or end", () => {
    progress.enter("syncing");
    expect(progress.lastSample()).toBeNull();

    const sample = sampleOf();
    progress.sample(sample);
    expect(progress.read()).toEqual({ step: "ready" });
    expect(progress.lastSample()).toBe(sample);

    progress.clear();
    expect(progress.lastSample()).toBeNull();
  });
});

describe("the download", () => {
  it("shows the bytes and stalls after 60 s without new ones", () => {
    progress.enter("preparing");
    progress.download(chunk(10));
    nowMs = 59 * SECOND;
    expect(progress.read()).toEqual({
      step: "downloading",
      download: chunk(10),
      isStalled: false,
    });

    nowMs = 60 * SECOND;
    // A retry that has not received anything yet is no progress.
    progress.download(chunk(10));
    expect(progress.read()).toMatchObject({ isStalled: true });

    progress.download(chunk(11));
    expect(progress.read()).toMatchObject({ isStalled: false });
  });

  it("never stalls while it moves slowly", () => {
    progress.enter("preparing");
    for (let bytes = 1; bytes <= 20; bytes += 1) {
      progress.download(chunk(bytes));
      nowMs += 59 * SECOND;
      expect(progress.read()).toMatchObject({ isStalled: false });
    }
  });

  it("starts the clock again for the second client", () => {
    progress.enter("preparing");
    progress.download(chunk(99));
    nowMs = 59 * SECOND;
    progress.download({ client: "nimbus", receivedBytes: 99, totalBytes: 100 });
    nowMs = 61 * SECOND;

    expect(progress.read()).toMatchObject({
      step: "downloading",
      isStalled: false,
    });
  });

  it("is preparing again once complete, not a download without data", () => {
    progress.enter("preparing");
    progress.download(chunk(100));
    // The checksum, the unpacking and geth's genesis take time on a slow disk.
    nowMs = 5 * MINUTE;
    expect(progress.read()).toEqual({ step: "preparing" });

    progress.download({ client: "nimbus", receivedBytes: 1, totalBytes: 100 });
    expect(progress.read()).toMatchObject({ step: "downloading" });
  });

  it("ignores a late chunk after a clear or a later step", () => {
    progress.enter("preparing");
    progress.clear();
    progress.download(chunk(10));
    expect(progress.read()).toBeNull();

    progress.enter("starting-geth");
    progress.download(chunk(10));
    expect(progress.read()?.step).toBe("starting-geth");
  });
});

describe("the sync", () => {
  const behind = (headSlot: number, distance: number) =>
    sampleOf({
      nimbusSyncing: nimbusAt(headSlot, distance),
      gatewayHeadSlot: null,
    });

  beforeEach(() => progress.enter("syncing"));

  it("measures Nimbus against the largest gap of this run", () => {
    progress.sample(behind(900, 100));
    expect(sync().nimbus).toMatchObject({ percent: 0, slotsBehind: 100 });

    progress.sample(behind(975, 25));
    expect(sync().nimbus).toMatchObject({ percent: 75, slotsBehind: 25 });
  });

  it("stalls Nimbus after 5 minutes at one head, also when the gap grows", () => {
    progress.sample(behind(900, 100));
    nowMs = 5 * MINUTE - 1;
    progress.sample(behind(900, 149));
    expect(sync().nimbus.isStalled).toBe(false);

    nowMs = 5 * MINUTE;
    progress.sample(behind(900, 150));
    expect(sync().nimbus.isStalled).toBe(true);
    expect(sync().geth.isStalled).toBe(false);

    progress.sample(behind(901, 149));
    expect(sync().nimbus.isStalled).toBe(false);
  });

  it("never stalls while both move slowly", () => {
    for (let i = 1; i <= 10; i += 1) {
      progress.sample({ ...behind(900 + i, 100), gethSyncing: gethAt(i, 99) });
      nowMs += 5 * MINUTE - 1;
      expect(sync().nimbus.isStalled).toBe(false);
      expect(sync().geth.isStalled).toBe(false);
    }
  });

  it("counts geth's state download as progress", () => {
    const accounts = (count: string) =>
      sampleOf({ gethSyncing: gethAt(50, 100, { syncedAccounts: count }) });
    progress.sample(accounts("0x1"));
    nowMs = 4 * MINUTE;
    progress.sample(accounts("0x2"));
    nowMs = 8 * MINUTE;
    progress.sample(accounts("0x2"));

    expect(sync().geth.isStalled).toBe(false);
  });

  it("does not count a higher target block as progress", () => {
    progress.sample(sampleOf({ gethSyncing: gethAt(50, 100) }));
    nowMs = 5 * MINUTE;
    progress.sample(sampleOf({ gethSyncing: gethAt(50, 150) }));

    expect(sync().geth.isStalled).toBe(true);
  });

  it("does not stall a client that waits, is synced or does not answer", () => {
    const sample = sampleOf({
      gethSyncing: false,
      nimbusSyncing: null,
    });
    progress.sample(sample);
    nowMs = 60 * MINUTE;
    progress.sample(sample);

    expect(sync().geth).toMatchObject({
      state: ClientSyncState.WAITING,
      isStalled: false,
    });
    expect(sync().nimbus).toMatchObject({
      state: ClientSyncState.UNREADABLE,
      isStalled: false,
    });
  });

  it("stalls a geth that waits without any peer", () => {
    const waiting = (gethPeers: number | null) =>
      sampleOf({ gethPeers, nimbusSyncing: nimbusAt(1000, 0, true) });
    progress.sample(waiting(0));
    nowMs = 5 * MINUTE;
    progress.sample(waiting(0));
    expect(sync().geth).toMatchObject({
      state: ClientSyncState.WAITING,
      isStalled: true,
    });

    // A peer is progress: geth may fetch headers now, which it does not show.
    progress.sample(waiting(1));
    nowMs = 60 * MINUTE;
    expect(sync().geth.isStalled).toBe(false);
  });

  it.each([
    [0, true],
    [1, false],
  ])(
    "with %i peers, stalls a geth at block 0 of 0: %s",
    (gethPeers, isStalled) => {
      // What a new geth answers until it has all headers, e.g. 40 s on devnet.
      const sample = sampleOf({ gethPeers, gethSyncing: gethAt(0, 0) });
      progress.sample(sample);
      nowMs = 5 * MINUTE;
      progress.sample(sample);

      expect(sync().geth).toMatchObject({
        state: ClientSyncState.WAITING,
        isStalled,
      });
    },
  );

  it("does not stall a waiting geth whose peers are unknown", () => {
    const sample = sampleOf({
      gethPeers: null,
      nimbusSyncing: nimbusAt(1000, 0, true),
    });
    progress.sample(sample);
    nowMs = 60 * MINUTE;
    progress.sample(sample);

    expect(sync().geth.isStalled).toBe(false);
  });

  it("starts the clock when a synced client falls behind", () => {
    progress.sample({ ...behind(1000, 0), gethSyncing: gethAt(1, 2) });
    nowMs = 60 * MINUTE;
    progress.sample(behind(1000, 40));

    expect(sync().nimbus.isStalled).toBe(false);
  });

  it("keeps the clock over one failed read", () => {
    progress.sample(behind(900, 100));
    nowMs = 3 * MINUTE;
    progress.sample(sampleOf({ nimbusSyncing: null }));
    nowMs = 5 * MINUTE;
    progress.sample(behind(900, 150));

    expect(sync().nimbus.isStalled).toBe(true);
  });

  it("is ready once caught up, and syncs again when it falls behind", () => {
    progress.sample(behind(900, 100));
    progress.sample(sampleOf());
    expect(progress.read()).toEqual({ step: "ready" });

    progress.sample(behind(1000, 40));
    // The gap of the finished sync does not count for the new one.
    expect(sync().nimbus).toMatchObject({ percent: 0, slotsBehind: 40 });
  });
});
