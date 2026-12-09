import type { JsonRpcEnvelope } from "../../bridge/types";
import { BlockSourceError, type SendBatch } from "./blockSource";
import type { IndexWorkerMessage } from "./indexWorkerProtocol";

/** The worker's end of the gateway relay. */
export interface RelayClient {
  /** Sends a batch to main, which runs it through the gateway selector. */
  readonly sendBatch: SendBatch;
  /** Hands main's reply to the waiting batch; an unknown id is ignored. */
  readonly settle: (id: number, replies: readonly JsonRpcEnvelope[]) => void;
}

/**
 * Light mode's block transport (design 4.4): the pinned gateway session lives
 * in main, so the worker posts each JSON-RPC batch there and waits for the
 * envelopes.
 * @param post - Sends a message to main.
 * @returns The transport and the reply hook.
 */
export function createRelayClient(
  post: (message: IndexWorkerMessage) => void,
): RelayClient {
  const waiting = new Map<
    number,
    (replies: readonly JsonRpcEnvelope[]) => void
  >();
  let nextId = 1;
  return {
    sendBatch: (requests, signal) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        const onAbort = (): void => {
          waiting.delete(id);
          reject(new BlockSourceError("gateway relay aborted"));
        };
        signal.addEventListener("abort", onAbort, { once: true });
        waiting.set(id, (replies) => {
          signal.removeEventListener("abort", onAbort);
          if (replies.length !== requests.length) {
            reject(
              new BlockSourceError("gateway relay returned a short batch"),
            );
          } else {
            resolve([...replies]);
          }
        });
        post({ type: "rpc", id, requests });
      }),
    settle: (id, replies) => {
      const resolve = waiting.get(id);
      waiting.delete(id);
      resolve?.(replies);
    },
  };
}
