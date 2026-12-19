import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createFakeGateway,
  type FakeGatewayState,
} from "../network/fakeGateway.fixtures";
import type { RoutedEndpoint } from "../network/gatewayHttp";
import {
  isNimbusDbEmpty,
  NIMBUS_DB_FILE,
  readAgreedCheckpoint,
} from "./checkpoint";

const ROOT_A = `0x${"aa".repeat(32)}`;
const ROOT_B = `0x${"bb".repeat(32)}`;
const FINALITY_PATH = "/eth/v1/beacon/states/head/finality_checkpoints";
const DEVNET_SLOT_MS = 6000;
const NO_WAIT = { sleep: async () => {}, slotMs: DEVNET_SLOT_MS };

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

/** Counts finality reads; after the first one, `then` changes the state. */
function changingAfterFirstRead(
  id: string,
  first: { epoch: string; root: string },
  then: { epoch: string; root: string },
) {
  const { state, endpoint } = gateway(id, { finalizedCheckpoint: first });
  let reads = 0;
  const counted: RoutedEndpoint = {
    ...endpoint,
    fetch: async (input, init) => {
      const response = await endpoint.fetch(input, init);
      if (String(input).endsWith(FINALITY_PATH)) {
        reads++;
        state.finalizedCheckpoint = then;
      }
      return response;
    },
  };
  return { endpoint: counted, reads: () => reads };
}

describe("readAgreedCheckpoint", () => {
  it("agrees when both return the same epoch and root", async () => {
    const a = gateway("a", {
      finalizedCheckpoint: { epoch: "12", root: ROOT_A },
    });
    const b = gateway("b", {
      finalizedCheckpoint: { epoch: "12", root: ROOT_A },
    });

    const result = await readAgreedCheckpoint(
      { primary: a.endpoint, secondary: b.endpoint },
      NO_WAIT,
    );

    expect(result).toEqual({
      kind: "agreed",
      epoch: 12,
      blockRoot: ROOT_A,
      gateway: a.endpoint,
    });
  });

  // Nimbus starts from genesis, not from the checkpoint, when the proxied
  // gateway has no light-client bootstrap for the trusted root (devnet run).
  it("proxies the second gateway when only it serves the light-client bootstrap", async () => {
    const a = gateway("a", {
      finalizedCheckpoint: { epoch: "12", root: ROOT_A },
      hasLightClientBootstrap: false,
    });
    const b = gateway("b", {
      finalizedCheckpoint: { epoch: "12", root: ROOT_A },
    });

    const result = await readAgreedCheckpoint(
      { primary: a.endpoint, secondary: b.endpoint },
      NO_WAIT,
    );

    expect(result).toEqual({
      kind: "agreed",
      epoch: 12,
      blockRoot: ROOT_A,
      gateway: b.endpoint,
    });
  });

  it("is no-bootstrap when neither gateway serves the light-client bootstrap", async () => {
    const a = gateway("a", {
      finalizedCheckpoint: { epoch: "12", root: ROOT_A },
      hasLightClientBootstrap: false,
    });
    const b = gateway("b", {
      finalizedCheckpoint: { epoch: "12", root: ROOT_A },
      hasLightClientBootstrap: false,
    });

    const result = await readAgreedCheckpoint(
      { primary: a.endpoint, secondary: b.endpoint },
      NO_WAIT,
    );

    expect(result).toEqual({ kind: "no-bootstrap" });
  });

  it("is mismatch for the same epoch and different roots", async () => {
    const a = gateway("a", {
      finalizedCheckpoint: { epoch: "12", root: ROOT_A },
    });
    const b = gateway("b", {
      finalizedCheckpoint: { epoch: "12", root: ROOT_B },
    });

    const result = await readAgreedCheckpoint(
      { primary: a.endpoint, secondary: b.endpoint },
      NO_WAIT,
    );

    expect(result).toEqual({ kind: "mismatch" });
  });

  it("reads again once when the epochs differ", async () => {
    const a = gateway("a", {
      finalizedCheckpoint: { epoch: "13", root: ROOT_B },
    });
    const b = changingAfterFirstRead(
      "b",
      { epoch: "12", root: ROOT_A },
      { epoch: "13", root: ROOT_B },
    );

    const result = await readAgreedCheckpoint(
      { primary: a.endpoint, secondary: b.endpoint },
      NO_WAIT,
    );

    expect(result).toEqual({
      kind: "agreed",
      epoch: 13,
      blockRoot: ROOT_B,
      gateway: a.endpoint,
    });
    expect(b.reads()).toBe(2);
  });

  it("waits one slot before re-reading checkpoints one epoch apart (minor 9)", async () => {
    const a = gateway("a", {
      finalizedCheckpoint: { epoch: "13", root: ROOT_B },
    });
    const b = changingAfterFirstRead(
      "b",
      { epoch: "12", root: ROOT_A },
      { epoch: "13", root: ROOT_B },
    );
    const waits: Array<{ ms: number; readsBefore: number }> = [];
    const sleep = async (ms: number): Promise<void> => {
      waits.push({ ms, readsBefore: b.reads() });
    };

    const result = await readAgreedCheckpoint(
      { primary: a.endpoint, secondary: b.endpoint },
      { sleep, slotMs: DEVNET_SLOT_MS },
    );

    expect(result.kind).toBe("agreed");
    expect(waits).toEqual([{ ms: DEVNET_SLOT_MS, readsBefore: 1 }]);
  });

  it("does not wait when the first read agrees", async () => {
    const a = gateway("a", {
      finalizedCheckpoint: { epoch: "12", root: ROOT_A },
    });
    const b = gateway("b", {
      finalizedCheckpoint: { epoch: "12", root: ROOT_A },
    });
    const waits: number[] = [];

    await readAgreedCheckpoint(
      { primary: a.endpoint, secondary: b.endpoint },
      { sleep: async (ms) => void waits.push(ms), slotMs: DEVNET_SLOT_MS },
    );

    expect(waits).toEqual([]);
  });

  it("is mismatch when the epochs still differ on the second read", async () => {
    const a = gateway("a", {
      finalizedCheckpoint: { epoch: "13", root: ROOT_B },
    });
    const b = changingAfterFirstRead(
      "b",
      { epoch: "12", root: ROOT_A },
      { epoch: "12", root: ROOT_A },
    );

    const result = await readAgreedCheckpoint(
      { primary: a.endpoint, secondary: b.endpoint },
      NO_WAIT,
    );

    expect(result).toEqual({ kind: "mismatch" });
    expect(b.reads()).toBe(2);
  });

  it("is too-few-gateways with one gateway", async () => {
    expect(await readAgreedCheckpoint(null, NO_WAIT)).toEqual({
      kind: "too-few-gateways",
    });
  });

  it("is too-few-gateways when the second does not answer", async () => {
    const a = gateway("a");
    const b = gateway("b", { isDown: true });

    const result = await readAgreedCheckpoint(
      { primary: a.endpoint, secondary: b.endpoint },
      NO_WAIT,
    );

    expect(result).toEqual({ kind: "too-few-gateways" });
  });

  it("is too-few-gateways when a gateway answers a malformed root", async () => {
    const a = gateway("a", {
      finalizedCheckpoint: { epoch: "12", root: "0x1234" },
    });
    const b = gateway("b", {
      finalizedCheckpoint: { epoch: "12", root: "0x1234" },
    });

    const result = await readAgreedCheckpoint(
      { primary: a.endpoint, secondary: b.endpoint },
      NO_WAIT,
    );

    expect(result).toEqual({ kind: "too-few-gateways" });
  });
});

describe("isNimbusDbEmpty", () => {
  let dataDir = "";

  afterEach(async () => {
    if (dataDir !== "") await rm(dataDir, { recursive: true, force: true });
  });

  it("an empty data dir is empty", async () => {
    dataDir = await mkdtemp(join(tmpdir(), "nimbus-db-"));

    expect(await isNimbusDbEmpty(dataDir)).toBe(true);
  });

  it("a missing data dir is empty", async () => {
    dataDir = await mkdtemp(join(tmpdir(), "nimbus-db-"));

    expect(await isNimbusDbEmpty(join(dataDir, "absent"))).toBe(true);
  });

  it("a dir with the database is not empty", async () => {
    dataDir = await mkdtemp(join(tmpdir(), "nimbus-db-"));
    await mkdir(join(dataDir, "db"));
    await writeFile(join(dataDir, NIMBUS_DB_FILE), "");

    expect(await isNimbusDbEmpty(dataDir)).toBe(false);
  });
});
