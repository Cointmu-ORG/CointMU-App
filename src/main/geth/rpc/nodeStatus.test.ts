import { afterEach, describe, expect, it, vi } from "vitest";
import type { FullNodeProgress } from "../../../bridge/node-progress";
import { NodeMode } from "../../../bridge/types";

const callGethRpc = vi.hoisted(() => vi.fn());
vi.mock("./rpcUtils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./rpcUtils")>()),
  callGethRpc,
}));

const { localNodeStatus, readNodeStatus } = await import("./nodeStatus");
const { setNodeMode } = await import("../../network/nodeMode");
const { createFullNodeProgress, fullNodeProgress } =
  await import("../../node/fullNodeProgress");
const { gethAt, nimbusAt, sampleOf } =
  await import("../../node/nodeSync.fixtures");

const RPC_PORT = 8545;
const WAITING = { isOnline: true, isWaiting: true, syncPercent: null };
const OFFLINE = {
  isOnline: false,
  isWaiting: false,
  syncPercent: null,
  peers: null,
};
const optimistic = nimbusAt(1000, 0, true);

/** The status after these local checks of a node that is up. */
function statusAfter(
  ...samples: readonly ReturnType<typeof sampleOf>[]
): ReturnType<typeof localNodeStatus> {
  const progress = createFullNodeProgress(() => 0);
  progress.enter("syncing");
  samples.forEach(progress.sample);
  return localNodeStatus(progress.read(), progress.lastSample());
}

afterEach(() => {
  setNodeMode(NodeMode.LIGHT);
  fullNodeProgress.clear();
  callGethRpc.mockReset();
});

describe("localNodeStatus", () => {
  it("is offline without a running full node", () => {
    expect(localNodeStatus(null, null)).toEqual(OFFLINE);
  });

  it.each<FullNodeProgress>([
    { step: "preparing" },
    {
      step: "downloading",
      download: { client: "geth", receivedBytes: 1, totalBytes: 2 },
      isStalled: false,
    },
    { step: "starting-geth", isStalled: false },
    { step: "starting-nimbus", isStalled: false },
    { step: "syncing", sync: null },
  ])("gets ready to sync while $step", (progress) => {
    expect(localNodeStatus(progress, null)).toEqual({
      ...WAITING,
      peers: null,
    });
  });

  it("shows geth's own percent and peers while it syncs", () => {
    const status = statusAfter(
      sampleOf({
        gethSyncing: gethAt(50, 100),
        gethPeers: 2,
        nimbusSyncing: optimistic,
      }),
    );

    expect(status).toEqual({
      isOnline: true,
      isWaiting: false,
      syncPercent: 50,
      peers: 2,
    });
  });

  it("shows Nimbus's percent while geth waits for it", () => {
    const status = statusAfter(
      sampleOf({ nimbusSyncing: nimbusAt(900, 100, true) }),
      sampleOf({ nimbusSyncing: nimbusAt(940, 60, true) }),
    );

    expect(status).toMatchObject({ isWaiting: false, syncPercent: 40 });
  });

  it("gets ready to sync while geth waits and Nimbus is in sync", () => {
    const status = statusAfter(
      sampleOf({ gethPeers: 0, nimbusSyncing: optimistic }),
    );

    expect(status).toEqual({ ...WAITING, peers: 0 });
  });

  it("is offline when geth does not answer", () => {
    const status = statusAfter(
      sampleOf({ gethSyncing: null, gethPeers: null }),
    );

    expect(status).toEqual(OFFLINE);
  });

  it("is synced once the node is ready", () => {
    expect(statusAfter(sampleOf())).toEqual({
      isOnline: true,
      isWaiting: false,
      syncPercent: null,
      peers: 4,
    });
  });
});

describe("readNodeStatus", () => {
  it("shows the local node in full mode, not what a server answers", async () => {
    setNodeMode(NodeMode.FULL);
    callGethRpc.mockResolvedValue(false);
    fullNodeProgress.enter("syncing");
    fullNodeProgress.sample(
      sampleOf({ gethSyncing: gethAt(50, 100), nimbusSyncing: optimistic }),
    );

    expect(await readNodeStatus(RPC_PORT)).toMatchObject({ syncPercent: 50 });
    expect(callGethRpc).not.toHaveBeenCalled();
  });

  it("asks the selected server in light mode", async () => {
    callGethRpc.mockImplementation(async (_port, method) =>
      method === "eth_syncing" ? false : "0x5",
    );

    expect(await readNodeStatus(RPC_PORT)).toEqual({
      isOnline: true,
      isWaiting: false,
      syncPercent: null,
      peers: 5,
    });
  });
});
