import { EventEmitter } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExplorerIndexPhase, MinerRange, NodeMode } from "../../bridge/types";
import type { IndexWorkerData } from "./indexWorkerProtocol";

/** A worker_threads.Worker stand-in that records what main sends it. */
class FakeWorker extends EventEmitter {
  static created: FakeWorker[] = [];
  readonly sent: { type: string }[] = [];
  readonly terminate = vi.fn(async () => {
    this.emit("exit", 1);
    return 1;
  });

  constructor(
    readonly file: string,
    readonly options: { workerData: IndexWorkerData },
  ) {
    super();
    FakeWorker.created.push(this);
  }

  postMessage(message: { type: string }): void {
    this.sent.push(message);
  }
}

const userData = { path: "/user-data" };
const run = { mode: NodeMode.FULL as NodeMode };

vi.mock("electron", () => ({ app: { getPath: () => userData.path } }));
vi.mock("node:worker_threads", () => ({ Worker: FakeWorker }));
vi.mock("../geth/process/ports", () => ({ getRpcPort: () => 8585 }));
vi.mock("../network/nodeMode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../network/nodeMode")>()),
  getNodeMode: () => run.mode,
}));
vi.mock("../network/gatewayRpc", () => ({ getGatewaySelector: () => null }));

const service = await import("./explorerIndexService");

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  FakeWorker.created = [];
  userData.path = "/user-data";
  run.mode = NodeMode.FULL;
});

afterEach(async () => {
  const stopping = service.stopExplorerIndex();
  FakeWorker.created.at(-1)?.emit("exit", 0);
  await stopping;
  vi.useRealTimers();
});

describe("explorerIndexService", () => {
  it("carries the user's reset made while stopped to the next worker", () => {
    service.requestIndexRebuild("reset by the user");
    service.startExplorerIndex();

    expect(FakeWorker.created[0].options.workerData).toEqual({
      dir: "/user-data/explorer-index/mainnet",
      source: { kind: "local", rpcUrl: "http://127.0.0.1:8585" },
      isLightMode: false,
      slotTiming: null,
      rebuildReason: "reset by the user",
    });
  });

  it("reads the gateways in light mode", () => {
    run.mode = NodeMode.LIGHT;
    service.startExplorerIndex();

    expect(FakeWorker.created[0].options.workerData).toMatchObject({
      source: { kind: "gateway" },
      isLightMode: true,
    });
  });

  it("renames the 1.x folder to the profile name before the worker starts", () => {
    userData.path = mkdtempSync(join(tmpdir(), "index-service-"));
    const legacy = join(userData.path, "explorer-index", "1912");
    mkdirSync(legacy, { recursive: true });
    writeFileSync(join(legacy, "blocks.sqlite"), "1.x");

    service.startExplorerIndex();

    const profileDir = join(userData.path, "explorer-index", "mainnet");
    expect(FakeWorker.created[0].options.workerData).toMatchObject({
      dir: profileDir,
    });
    expect(readFileSync(join(profileDir, "blocks.sqlite"), "utf8")).toBe("1.x");
    expect(existsSync(legacy)).toBe(false);
    rmSync(userData.path, { recursive: true, force: true });
  });

  it("answers the worker's relayed batch with one envelope per call", async () => {
    run.mode = NodeMode.LIGHT;
    service.startExplorerIndex();
    const [worker] = FakeWorker.created;

    worker.emit("message", {
      type: "rpc",
      id: 7,
      requests: [
        { method: "eth_blockNumber", params: [] },
        { method: "eth_syncing", params: [] },
      ],
    });
    await vi.waitFor(() => expect(worker.sent).toHaveLength(1));

    expect(worker.sent[0]).toMatchObject({
      type: "rpc-reply",
      id: 7,
      replies: [{ error: expect.anything() }, { error: expect.anything() }],
    });
  });

  it("terminates a worker that does not stop within the bound", async () => {
    service.startExplorerIndex();
    const [worker] = FakeWorker.created;

    const stopping = service.stopExplorerIndex();
    await vi.advanceTimersByTimeAsync(2000);
    await stopping;

    expect(worker.sent.at(-1)).toEqual({ type: "stop" });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("answers null when the worker does not reply in time", async () => {
    service.startExplorerIndex();

    const answer = service.queryMinerDistribution(MinerRange.WEEK);
    await vi.advanceTimersByTimeAsync(5000);

    expect(await answer).toBeNull();
  });

  it("answers null without a worker", async () => {
    expect(await service.queryIndexStatus()).toBeNull();
  });

  it("reports PAUSED when this run has not started the index yet", async () => {
    vi.resetModules();
    const fresh = await import("./explorerIndexService");

    expect(await fresh.queryIndexStatus()).toEqual({
      phase: ExplorerIndexPhase.PAUSED,
      lowestBlock: null,
      highestBlock: null,
      nodeHead: null,
      percent: 0,
    });
    expect(await fresh.queryMinerDistribution(MinerRange.WEEK)).toBeNull();
  });
});
