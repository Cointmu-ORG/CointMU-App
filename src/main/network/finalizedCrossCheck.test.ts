import { describe, expect, it, vi } from "vitest";
import { CrossCheckKind } from "../../bridge/types";
import type { EndpointPair } from "./endpointSelector";
import {
  createFakeGateway,
  type FakeGatewayState,
} from "./fakeGateway.fixtures";
import {
  compareFinalityCheckpoints,
  compareFinalizedBlocks,
  runFinalizedCrossCheck,
} from "./finalizedCrossCheck";
import type { RoutedEndpoint } from "./gatewayHttp";

const HASH_A = `0x${"0f".repeat(32)}`;
const HASH_B = `0x${"ee".repeat(32)}`;
const ROOT_A = `0x${"aa".repeat(32)}`;
const ROOT_B = `0x${"bb".repeat(32)}`;

function gateway(id: string, overrides: Partial<FakeGatewayState> = {}) {
  const fake = createFakeGateway(overrides);
  const endpoint: RoutedEndpoint = {
    id,
    rpcUrl: `https://${id}.test:8545`,
    beaconUrl: `https://${id}.test:5052`,
    fetch: fake.fetch,
  };
  return { state: fake.state, endpoint };
}

function pairOf(a: Partial<FakeGatewayState>, b: Partial<FakeGatewayState>) {
  const first = gateway("a", a);
  const second = gateway("b", b);
  const pair = { primary: first.endpoint, secondary: second.endpoint };
  return { pair, a: first.state, b: second.state };
}

describe("compareFinalizedBlocks", () => {
  it("agrees when both finalized the same block", async () => {
    const { pair } = pairOf({}, {});

    expect(await compareFinalizedBlocks(pair)).toBeNull();
  });

  it("reports both hashes when the same finalized block differs", async () => {
    const { pair } = pairOf(
      { finalizedHash: HASH_A },
      { finalizedHash: HASH_B },
    );

    expect(await compareFinalizedBlocks(pair)).toEqual({
      kind: CrossCheckKind.FINALIZED_BLOCK,
      selectedId: "a",
      otherId: "b",
      selectedValue: HASH_A,
      otherValue: HASH_B,
    });
  });

  it("compares at the lower finalized block when one gateway is ahead", async () => {
    const { pair, a } = pairOf(
      {
        finalizedNumber: 992,
        finalizedHash: HASH_B,
        blockHashes: { 990: HASH_A },
      },
      { finalizedNumber: 990, finalizedHash: HASH_A },
    );

    expect(await compareFinalizedBlocks(pair)).toBeNull();
    expect(a.rpcParams).toContainEqual(["0x3de", false]);
  });

  it("reports the ahead gateway's hash at the lower block when it differs", async () => {
    const other = `0x${"cc".repeat(32)}`;
    const { pair } = pairOf(
      { finalizedNumber: 990, finalizedHash: HASH_A },
      {
        finalizedNumber: 995,
        finalizedHash: HASH_B,
        blockHashes: { 990: other },
      },
    );

    expect(await compareFinalizedBlocks(pair)).toMatchObject({
      selectedValue: HASH_A,
      otherValue: other,
    });
  });

  it("skips when the other gateway does not answer", async () => {
    const { pair } = pairOf(
      { finalizedHash: HASH_A },
      { finalizedHash: HASH_B, unreachableMethods: ["eth_getBlockByNumber"] },
    );

    expect(await compareFinalizedBlocks(pair)).toBeNull();
  });
});

describe("compareFinalityCheckpoints", () => {
  it("reports both checkpoints when the same epoch has another root", async () => {
    const { pair } = pairOf(
      { finalizedCheckpoint: { epoch: "12", root: ROOT_A } },
      { finalizedCheckpoint: { epoch: "12", root: ROOT_B } },
    );

    expect(await compareFinalityCheckpoints(pair)).toEqual({
      kind: CrossCheckKind.FINALITY_CHECKPOINT,
      selectedId: "a",
      otherId: "b",
      selectedValue: `12:${ROOT_A}`,
      otherValue: `12:${ROOT_B}`,
    });
  });

  it("skips checkpoints of different epochs", async () => {
    const { pair } = pairOf(
      { finalizedCheckpoint: { epoch: "12", root: ROOT_A } },
      { finalizedCheckpoint: { epoch: "13", root: ROOT_B } },
    );

    expect(await compareFinalityCheckpoints(pair)).toBeNull();
  });

  it("skips when a gateway is down", async () => {
    const { pair } = pairOf({}, { isDown: true });

    expect(await compareFinalityCheckpoints(pair)).toBeNull();
  });
});

describe("runFinalizedCrossCheck", () => {
  const stub = (
    execution: EndpointPair | null,
    beacon: EndpointPair | null,
  ) => ({
    executionPair: vi.fn(() => Promise.resolve(execution)),
    beaconPair: vi.fn(() => Promise.resolve(beacon)),
    reportMismatch: vi.fn(),
  });

  it("compares nothing without a second gateway", async () => {
    const { pair } = pairOf({ finalizedHash: HASH_A }, {});
    const selector = stub(
      { primary: pair.primary, secondary: null },
      { primary: pair.primary, secondary: null },
    );

    await runFinalizedCrossCheck(selector);

    expect(selector.reportMismatch).not.toHaveBeenCalled();
  });

  it("reports an execution mismatch once and skips the beacon compare", async () => {
    const { pair } = pairOf(
      {
        finalizedHash: HASH_A,
        finalizedCheckpoint: { epoch: "12", root: ROOT_A },
      },
      {
        finalizedHash: HASH_B,
        finalizedCheckpoint: { epoch: "12", root: ROOT_B },
      },
    );
    const selector = stub(pair, pair);

    await runFinalizedCrossCheck(selector);

    expect(selector.reportMismatch).toHaveBeenCalledTimes(1);
    expect(selector.reportMismatch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: CrossCheckKind.FINALIZED_BLOCK }),
    );
    expect(selector.beaconPair).not.toHaveBeenCalled();
  });

  it("reports a beacon mismatch when execution agrees", async () => {
    const { pair } = pairOf(
      { finalizedCheckpoint: { epoch: "12", root: ROOT_A } },
      { finalizedCheckpoint: { epoch: "12", root: ROOT_B } },
    );
    const selector = stub(pair, pair);

    await runFinalizedCrossCheck(selector);

    expect(selector.reportMismatch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: CrossCheckKind.FINALITY_CHECKPOINT }),
    );
  });
});
