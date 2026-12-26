import { describe, expect, it, vi } from "vitest";
import { ClientSyncState } from "../../bridge/node-progress";
import { gethAt, nimbusAt, sampleOf } from "./nodeSync.fixtures";
import { isNodeReady, readGeth, readNimbus } from "./nodeSyncView";

vi.mock("electron", () => ({ app: {}, net: {} }));

describe("readGeth", () => {
  it("gives the percent, the blocks and the peers while geth syncs", () => {
    const { view } = readGeth(sampleOf({ gethSyncing: gethAt(50, 100) }));

    expect(view).toEqual({
      state: ClientSyncState.SYNCING,
      percent: 50,
      currentBlock: 50,
      targetBlock: 100,
      peers: 4,
    });
  });

  it("has all blocks while a restarted geth only builds its indexes", () => {
    const { view } = readGeth(sampleOf({ gethSyncing: gethAt(50, 0) }));

    expect(view).toMatchObject({
      percent: 100,
      currentBlock: 50,
      targetBlock: 50,
    });
  });

  it("is waiting, not synced, while its head is not verified", () => {
    const sample = sampleOf({ nimbusSyncing: nimbusAt(1000, 0, true) });

    expect(readGeth(sample).view.state).toBe(ClientSyncState.WAITING);
  });

  it("is waiting, not at 0 percent, at block 0 without a target", () => {
    expect(readGeth(sampleOf({ gethSyncing: gethAt(0, 0) })).view).toEqual({
      state: ClientSyncState.WAITING,
      percent: null,
      currentBlock: null,
      targetBlock: null,
      peers: 4,
    });
    // With a target, block 0 is a real 0 percent.
    expect(
      readGeth(sampleOf({ gethSyncing: gethAt(0, 100) })).view,
    ).toMatchObject({ state: ClientSyncState.SYNCING, percent: 0 });
  });

  it("is waiting while Nimbus cannot say whether the head is verified", () => {
    const sample = sampleOf({ nimbusSyncing: null });

    expect(readGeth(sample).view.state).toBe(ClientSyncState.WAITING);
  });

  it("is synced once it does not sync and the head is verified", () => {
    expect(readGeth(sampleOf()).view.state).toBe(ClientSyncState.SYNCED);
  });

  it.each([null, true, "no"])("is unreadable on the answer %s", (answer) => {
    const sample = sampleOf({ gethSyncing: answer });

    expect(readGeth(sample).view.state).toBe(ClientSyncState.UNREADABLE);
    expect(readNimbus(sample, 0).view.state).toBe(ClientSyncState.SYNCED);
  });
});

describe("readNimbus", () => {
  it("counts the slots behind the servers when that is more", () => {
    const sample = sampleOf({
      nimbusSyncing: nimbusAt(940, 40),
      gatewayHeadSlot: 1000,
    });

    expect(readNimbus(sample, 60).view).toEqual({
      state: ClientSyncState.SYNCING,
      percent: 0,
      slotsBehind: 60,
      peers: 3,
    });
  });

  it("goes by sync_distance when no server answers", () => {
    const sample = sampleOf({
      nimbusSyncing: nimbusAt(940, 40),
      gatewayHeadSlot: null,
    });

    expect(readNimbus(sample, 40).view.slotsBehind).toBe(40);
  });

  it("gives the closed share of the largest gap", () => {
    const sample = sampleOf({
      nimbusSyncing: nimbusAt(975, 25),
      gatewayHeadSlot: 1000,
    });

    expect(readNimbus(sample, 100).view.percent).toBe(75);
  });

  it("gives 0 percent when the gap is larger than ever", () => {
    const sample = sampleOf({ nimbusSyncing: nimbusAt(850, 150) });

    expect(readNimbus(sample, 100).view.percent).toBe(0);
  });

  it("syncs while it lags behind the servers, although it says it does not", () => {
    const sample = sampleOf({
      nimbusSyncing: nimbusAt(1000, 0),
      gatewayHeadSlot: 1003,
    });

    expect(readNimbus(sample, 3).view).toMatchObject({
      state: ClientSyncState.SYNCING,
      slotsBehind: 3,
    });
  });

  it.each([null, {}, { ...nimbusAt(1, 1), sync_distance: "-1" }])(
    "is unreadable on the answer %j",
    (answer) => {
      const sample = sampleOf({ nimbusSyncing: answer });

      expect(readNimbus(sample, 0).view.state).toBe(ClientSyncState.UNREADABLE);
      expect(isNodeReady(sample)).toBe(false);
    },
  );
});

describe("isNodeReady", () => {
  it("is ready when caught up with a verified head", () => {
    expect(isNodeReady(sampleOf())).toBe(true);
  });

  it("is not ready while the head is optimistic", () => {
    const sample = sampleOf({ nimbusSyncing: nimbusAt(1000, 0, true) });

    expect(isNodeReady(sample)).toBe(false);
  });

  it("is not ready while geth syncs or does not answer", () => {
    expect(isNodeReady(sampleOf({ gethSyncing: gethAt(9, 10) }))).toBe(false);
    expect(isNodeReady(sampleOf({ gethSyncing: null }))).toBe(false);
  });
});
