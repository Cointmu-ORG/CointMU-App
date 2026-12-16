import { describe, expect, it, vi } from "vitest";
import type { RoutedEndpoint } from "./gatewayHttp";
import {
  checkLocalNode,
  isLocalNodeCaughtUp,
  parseNodeSyncing,
  type LocalSyncInput,
} from "./localNodeSource";

const SYNCED: LocalSyncInput = {
  gethSyncing: false,
  nimbusSyncing: false,
  localHeadSlot: 100,
  gatewayHeadSlot: 100,
};

const LOCAL: RoutedEndpoint = {
  id: "local",
  rpcUrl: "http://127.0.0.1:8545",
  beaconUrl: "http://127.0.0.1:5052",
  fetch,
};

describe("isLocalNodeCaughtUp", () => {
  it("is caught up at a lag of 2 slots", () => {
    expect(isLocalNodeCaughtUp({ ...SYNCED, localHeadSlot: 98 })).toBe(true);
  });

  it("is not caught up at 3", () => {
    expect(isLocalNodeCaughtUp({ ...SYNCED, localHeadSlot: 97 })).toBe(false);
  });

  it("is not caught up while geth syncs", () => {
    expect(isLocalNodeCaughtUp({ ...SYNCED, gethSyncing: true })).toBe(false);
  });

  it("is not caught up while Nimbus syncs", () => {
    expect(isLocalNodeCaughtUp({ ...SYNCED, nimbusSyncing: true })).toBe(false);
  });

  it("goes by the sync flags alone when no gateway answers", () => {
    expect(isLocalNodeCaughtUp({ ...SYNCED, gatewayHeadSlot: null })).toBe(
      true,
    );
  });
});

describe("parseNodeSyncing", () => {
  it("reads head_slot and is_syncing", () => {
    expect(parseNodeSyncing({ head_slot: "123", is_syncing: false })).toEqual({
      headSlot: 123,
      isSyncing: false,
    });
  });

  it("refuses a malformed answer", () => {
    expect(() =>
      parseNodeSyncing({ head_slot: "x", is_syncing: false }),
    ).toThrow("malformed /eth/v1/node/syncing");
    expect(() => parseNodeSyncing(null)).toThrow(
      "malformed /eth/v1/node/syncing",
    );
  });
});

describe("checkLocalNode", () => {
  it("lets the local node in once caught up", async () => {
    const setLocal = vi.fn();

    await checkLocalNode({
      endpoint: LOCAL,
      readSyncInput: async () => SYNCED,
      setLocal,
    });

    expect(setLocal).toHaveBeenCalledWith(LOCAL);
  });

  it("takes it out when it falls behind", async () => {
    const setLocal = vi.fn();

    await checkLocalNode({
      endpoint: LOCAL,
      readSyncInput: async () => ({ ...SYNCED, localHeadSlot: 50 }),
      setLocal,
    });

    expect(setLocal).toHaveBeenCalledWith(null);
  });

  it("takes it out when it does not answer", async () => {
    const setLocal = vi.fn();

    await checkLocalNode({
      endpoint: LOCAL,
      readSyncInput: async () => {
        throw new Error("connect ECONNREFUSED");
      },
      setLocal,
    });

    expect(setLocal).toHaveBeenCalledWith(null);
  });
});
