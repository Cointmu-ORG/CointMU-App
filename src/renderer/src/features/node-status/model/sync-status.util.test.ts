import { describe, expect, it } from "vitest";
import type { FullNodeProgress, GethSync } from "@bridge/node-progress";
import {
  INITIAL_SYNC_TRACKER,
  deriveSyncStatus,
  computeBlockRate,
  toEtaDuration,
} from "./sync-status.util";
import type { SyncStatus, SyncTracker } from "./sync-status.types";

const POLL_MS = 2000;
const PEERS = 3;

/**
 * Feeds polls through deriveSyncStatus in order, POLL_MS apart.
 * @param polls - What main answered.
 * @returns The status after every poll and the final tracker.
 */
function runPolls(polls: FullNodeProgress[]): {
  statuses: SyncStatus[];
  tracker: SyncTracker;
} {
  let tracker = INITIAL_SYNC_TRACKER;
  const statuses = polls.map((poll, index) => {
    const step = deriveSyncStatus(tracker, poll, index * POLL_MS);
    tracker = step.tracker;
    return step.status;
  });
  return { statuses, tracker };
}

/**
 * @param geth - What differs from a geth that waits for a target.
 * @returns A running node's progress, Nimbus already in sync.
 */
function gethLine(geth: Partial<GethSync>): FullNodeProgress {
  return {
    step: "syncing",
    sync: {
      geth: {
        state: "waiting",
        percent: null,
        currentBlock: null,
        targetBlock: null,
        peers: PEERS,
        isStalled: false,
        ...geth,
      },
      nimbus: {
        state: "synced",
        percent: null,
        slotsBehind: 0,
        peers: PEERS,
        isStalled: false,
      },
    },
  };
}

/**
 * @param currentBlock - The local head.
 * @param targetBlock - The network head.
 * @param more - Further fields of geth's line.
 * @returns The progress of a syncing geth.
 */
function syncingAt(
  currentBlock: number,
  targetBlock: number,
  more: Partial<GethSync> = {},
): FullNodeProgress {
  return gethLine({
    state: "syncing",
    percent: (currentBlock / targetBlock) * 100,
    currentBlock,
    targetBlock,
    ...more,
  });
}

describe("deriveSyncStatus", () => {
  it.each<[string, FullNodeProgress]>([
    ["the software is checked", { step: "preparing" }],
    ["geth starts", { step: "starting-geth", isStalled: false }],
    ["the first check is due", { step: "syncing", sync: null }],
    ["geth has no target", gethLine({})],
    ["geth does not answer", gethLine({ state: "unreadable", peers: null })],
    ["geth only builds indexes", syncingAt(120, 120)],
  ])("waits while %s", (_name, progress) => {
    const { statuses } = runPolls([progress]);

    expect(statuses[0]).toMatchObject({
      status: "waiting",
      progressPercent: null,
      etaSeconds: null,
    });
  });

  it.each([gethLine({ peers: 0 }), syncingAt(5, 10, { peers: 0 })])(
    "says that geth has no peers",
    (progress) => {
      expect(runPolls([progress]).statuses[0].status).toBe("no-peers");
    },
  );

  it("is synced once main says the node is ready", () => {
    expect(runPolls([{ step: "ready" }]).statuses[0].status).toBe("synced");
  });

  it("floors the percent to one decimal so it never reads 100", () => {
    const { statuses } = runPolls([syncingAt(9999, 10000)]);

    expect(statuses[0]).toMatchObject({
      status: "syncing",
      currentBlock: 9999,
      highestBlock: 10000,
      progressPercent: 99.9,
    });
  });

  it("withholds the ETA until the window has enough samples", () => {
    const { statuses } = runPolls([
      syncingAt(100, 1100),
      syncingAt(200, 1100),
      syncingAt(300, 1100),
    ]);

    expect(statuses[1].etaSeconds).toBeNull();
    // 200 blocks over 4s = 50 blocks/s; 800 blocks left = 16s.
    expect(statuses[2].etaSeconds).toBe(16);
  });

  it("keeps the ETA between two polls that carry the same check", () => {
    const { statuses, tracker } = runPolls([
      syncingAt(100, 1100),
      syncingAt(200, 1100),
      syncingAt(300, 1100),
      syncingAt(300, 1100),
      syncingAt(300, 1100),
    ]);

    expect(statuses[4].etaSeconds).toBe(16);
    expect(tracker.rateSamples).toHaveLength(3);
  });

  it("shows no ETA for a stalled geth", () => {
    const { statuses } = runPolls([
      syncingAt(100, 1100),
      syncingAt(200, 1100),
      syncingAt(300, 1100),
      syncingAt(300, 1100, { isStalled: true }),
    ]);

    expect(statuses[3]).toMatchObject({ status: "syncing", etaSeconds: null });
  });

  it("restarts the rate window when the head goes backwards", () => {
    const { statuses, tracker } = runPolls([
      syncingAt(100, 1100),
      syncingAt(200, 1100),
      syncingAt(50, 1100),
    ]);

    expect(tracker.rateSamples).toHaveLength(1);
    expect(statuses[2].etaSeconds).toBeNull();
  });
});

describe("computeBlockRate", () => {
  it("returns null when the head did not move", () => {
    const samples = [0, 1, 2].map((i) => ({
      block: 10,
      timestampMs: i * POLL_MS,
    }));

    expect(computeBlockRate(samples)).toBeNull();
  });
});

describe("toEtaDuration", () => {
  it("keeps seconds under a minute", () => {
    expect(toEtaDuration(45)).toEqual({ hours: 0, minutes: 0, seconds: 45 });
  });

  it("rounds to whole minutes from one minute up", () => {
    expect(toEtaDuration(89)).toEqual({ hours: 0, minutes: 1, seconds: 0 });
    expect(toEtaDuration(90)).toEqual({ hours: 0, minutes: 2, seconds: 0 });
  });

  it("splits hours and drops seconds from one hour up", () => {
    expect(toEtaDuration(3725)).toEqual({ hours: 1, minutes: 2, seconds: 0 });
  });
});
