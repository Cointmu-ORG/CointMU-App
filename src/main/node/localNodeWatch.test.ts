import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClientSyncState } from "../../bridge/node-progress";
import type { EndpointSelector } from "../network/endpointSelector";
import { setGatewaySelector } from "../network/gatewayRpc";
import { LOCAL_ENDPOINT_ID } from "../network/localNodeSource";
import { fullNodeProgress } from "./fullNodeProgress";
import { startLocalNodeWatch, stopLocalNodeWatch } from "./localNodeWatch";
import { gethAt, nimbusAt } from "./nodeSync.fixtures";

vi.mock("electron", () => ({ app: {}, net: {} }));

const SYNCING = "/eth/v1/node/syncing";
const PEER_COUNT = "/eth/v1/node/peer_count";
const LOCAL = expect.objectContaining({ id: LOCAL_ENDPOINT_ID });

const json = (body: unknown): Response => new Response(JSON.stringify(body));
const never = (): Promise<Response> => new Promise(() => undefined);
const refused = async (): Promise<Response> => {
  throw new TypeError("fetch failed");
};

type Answer = () => Promise<Response>;
/** The local node's answers, by JSON-RPC method or beacon path. */
let local: Record<string, Answer>;
let asked: string[];
const setLocalEndpoint = vi.fn();

const localFetch = async (
  url: string,
  init?: RequestInit,
): Promise<Response> => {
  const key =
    init?.method === "POST"
      ? (JSON.parse(String(init.body)) as { method: string }).method
      : new URL(url).pathname;
  asked.push(key);
  return (local[key] ?? refused)();
};

beforeEach(() => {
  asked = [];
  local = {
    eth_syncing: async () => json({ result: false }),
    net_peerCount: async () => json({ result: "0x4" }),
    [SYNCING]: async () => json({ data: nimbusAt(1000, 0) }),
    [PEER_COUNT]: async () => json({ data: { connected: "2" } }),
  };
  vi.stubGlobal("fetch", localFetch);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  setGatewaySelector({
    // The server is in sync at slot 1000, whatever the local node says.
    beaconGateway: () => ({
      id: "a",
      rpcUrl: "https://a.test",
      beaconUrl: "https://a.test",
      fetch: async () => json({ data: nimbusAt(1000, 0) }),
    }),
    setLocalEndpoint,
  } as unknown as EndpointSelector);
  fullNodeProgress.enter("syncing");
});

afterEach(() => {
  stopLocalNodeWatch();
  setGatewaySelector(null);
  fullNodeProgress.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setLocalEndpoint.mockReset();
});

describe("the local node check", () => {
  it("records the local sync, not the server's", async () => {
    local.eth_syncing = async () => json({ result: gethAt(50, 100) });
    local[SYNCING] = async () => json({ data: nimbusAt(900, 90) });

    startLocalNodeWatch();

    await vi.waitFor(() =>
      expect(fullNodeProgress.read()).toMatchObject({
        step: "syncing",
        sync: {
          geth: { currentBlock: 50, targetBlock: 100, peers: 4 },
          nimbus: { slotsBehind: 100, peers: 2 },
        },
      }),
    );
    expect(setLocalEndpoint).toHaveBeenLastCalledWith(null);
  });

  it("is ready with the same check that lets the local node in", async () => {
    startLocalNodeWatch();

    await vi.waitFor(() =>
      expect(fullNodeProgress.read()).toEqual({ step: "ready" }),
    );
    expect(setLocalEndpoint).toHaveBeenLastCalledWith(LOCAL);
  });

  it("does not hold up the local node for a slow peer read", async () => {
    local.net_peerCount = never;
    local[PEER_COUNT] = never;

    startLocalNodeWatch();

    await vi.waitFor(() =>
      expect(setLocalEndpoint).toHaveBeenLastCalledWith(LOCAL),
    );
    expect(asked).toContain(PEER_COUNT);
    expect(fullNodeProgress.read()).toEqual({ step: "syncing", sync: null });
  });

  it("records the sync without peers when the peer reads fail", async () => {
    local.eth_syncing = async () => json({ result: gethAt(50, 100) });
    local.net_peerCount = refused;
    local[PEER_COUNT] = async () => json({ data: { connected: "many" } });

    startLocalNodeWatch();

    await vi.waitFor(() =>
      expect(fullNodeProgress.read()).toMatchObject({
        sync: { geth: { percent: 50, peers: null }, nimbus: { peers: null } },
      }),
    );
  });

  it("keeps Nimbus's line while geth does not answer", async () => {
    local.eth_syncing = refused;

    startLocalNodeWatch();

    await vi.waitFor(() =>
      expect(fullNodeProgress.read()).toMatchObject({
        sync: {
          geth: { state: ClientSyncState.UNREADABLE },
          nimbus: { state: ClientSyncState.SYNCED },
        },
      }),
    );
    expect(setLocalEndpoint).toHaveBeenLastCalledWith(null);
  });

  it("asks each client for its sync once per check", async () => {
    startLocalNodeWatch();
    await vi.waitFor(() => expect(asked).toHaveLength(4));

    expect(asked.toSorted()).toEqual(
      [SYNCING, PEER_COUNT, "eth_syncing", "net_peerCount"].toSorted(),
    );
  });
});
