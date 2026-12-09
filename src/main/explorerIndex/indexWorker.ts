import { format } from "node:util";
import { parentPort, workerData } from "node:worker_threads";
import { BlockIndexer } from "./blockIndexer";
import { createBlockSource, createHttpBlockSource } from "./blockSource";
import { slotCalculator } from "./indexedBlock";
import {
  answerQuery,
  type IndexWorkerData,
  type IndexWorkerMessage,
  type IndexWorkerRequest,
  type LogLevel,
} from "./indexWorkerProtocol";
import { createRelayClient } from "./relayClient";

// Entry of the explorer index worker thread. The indexer and its SQLite
// connection live here, so backfill writes, VACUUM, the v2 migration and
// opening a large index never block the main process event loop (windows, IPC).

const port = parentPort;
if (port === null) throw new Error("indexWorker must run as a worker thread");
const post = (message: IndexWorkerMessage): void => port.postMessage(message);

// electron-log only hooks the main thread's console; forward to it.
for (const level of ["log", "warn", "error"] as const satisfies LogLevel[]) {
  console[level] = (...args: unknown[]): void =>
    post({ type: "log", level, message: format(...args) });
}

const { dir, source, isLightMode, slotTiming, rebuildReason } =
  workerData as IndexWorkerData;
const relay = createRelayClient(post);
const indexer = new BlockIndexer(
  dir,
  source.kind === "local"
    ? createHttpBlockSource(source.rpcUrl)
    : createBlockSource(relay.sendBatch),
  { isLightMode, slotOf: slotCalculator(slotTiming), nowMs: Date.now },
);
if (rebuildReason !== null) indexer.requestRebuild(rebuildReason);
indexer.start();

port.on("message", async (request: IndexWorkerRequest) => {
  if (request.type === "stop") {
    await indexer.stop();
    post({ type: "stopped" });
    process.exit(0);
  }
  if (request.type === "rebuild") {
    indexer.requestRebuild(request.reason);
    return;
  }
  if (request.type === "rpc-reply") {
    relay.settle(request.id, request.replies);
    return;
  }
  post({ type: "reply", id: request.id, value: answerQuery(indexer, request) });
});
