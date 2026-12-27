import { createConnection } from "node:net";
import type { JsonRpcEnvelope } from "../../../bridge/types";

const JSON_RPC_VERSION = "2.0";
const JSON_RPC_INTERNAL_ERROR = -32603;
const LINE_SEPARATOR = "\n";

/** geth gave no usable answer: no socket, a timeout, an early close or no JSON. */
export class GethUnreachableError extends Error {
  override name = "GethUnreachableError";
}

let nextRequestId = 1;

/**
 * Splits buffered IPC output into complete lines; geth ends every JSON
 * message with a newline.
 * @param buffer - Text received so far.
 * @returns The complete non-empty lines and the unfinished remainder.
 */
export function splitJsonLines(buffer: string): {
  lines: string[];
  rest: string;
} {
  const parts = buffer.split(LINE_SEPARATOR);
  const rest = parts.pop() ?? "";
  const lines = parts.map((line) => line.trim()).filter((line) => line !== "");
  return { lines, rest };
}

/**
 * @param message - What went wrong.
 * @returns A JSON-RPC internal-error envelope.
 */
export function internalErrorEnvelope(message: string): JsonRpcEnvelope {
  return { error: { code: JSON_RPC_INTERNAL_ERROR, message } };
}

/**
 * Converts one line of geth output into an envelope for the given request.
 * @param line - One JSON line.
 * @param requestId - The id of the pending request.
 * @returns The envelope, or null when the line answers a different id.
 * @throws {GethUnreachableError} When the line is no JSON.
 */
export function parseResponseLine(
  line: string,
  requestId: number,
): JsonRpcEnvelope | null {
  let message: { id?: unknown; result?: unknown; error?: unknown };
  try {
    message = JSON.parse(line);
  } catch {
    throw new GethUnreachableError("geth IPC returned malformed JSON");
  }
  if (message.id !== requestId) return null;
  if (message.error && typeof message.error === "object") {
    const error = message.error as { code?: unknown; message?: unknown };
    return {
      error: {
        code:
          typeof error.code === "number" ? error.code : JSON_RPC_INTERNAL_ERROR,
        message:
          typeof error.message === "string" ? error.message : "geth IPC error",
        ...("data" in error ? { data: (error as { data: unknown }).data } : {}),
      },
    };
  }
  return { result: message.result ?? null };
}

/**
 * Sends one JSON-RPC request over the geth IPC socket (unix socket or Windows
 * named pipe) on a short-lived connection.
 * @param socketPath - The geth --ipcpath endpoint.
 * @param method - The JSON-RPC method.
 * @param params - The positional parameters.
 * @param timeoutMs - Deadline for the whole exchange.
 * @returns The node's result or error.
 * @throws {GethUnreachableError} When geth gave no usable answer.
 */
export function requestGethIpc(
  socketPath: string,
  method: string,
  params: readonly unknown[],
  timeoutMs: number,
): Promise<JsonRpcEnvelope> {
  const id = nextRequestId++;
  return new Promise((resolve, reject) => {
    const socket = createConnection(socketPath);
    let chunks: string[] = [];

    // The first outcome counts; later calls change nothing.
    const close = (): void => {
      clearTimeout(timer);
      socket.destroy();
    };
    const finish = (envelope: JsonRpcEnvelope): void => {
      close();
      resolve(envelope);
    };
    const fail = (message: string): void => {
      close();
      reject(new GethUnreachableError(message));
    };

    const timer = setTimeout(
      () => fail(`geth IPC ${method} timed out`),
      timeoutMs,
    );

    socket.setEncoding("utf8");
    socket.on("connect", () => {
      const request = { jsonrpc: JSON_RPC_VERSION, id, method, params };
      socket.write(JSON.stringify(request) + LINE_SEPARATOR);
    });
    socket.on("data", (chunk: string) => {
      chunks.push(chunk);
      // Splitting on every chunk would scan a large answer again and again.
      if (!chunk.includes(LINE_SEPARATOR)) return;
      const { lines, rest } = splitJsonLines(chunks.join(""));
      chunks = [rest];
      try {
        for (const line of lines) {
          const envelope = parseResponseLine(line, id);
          if (envelope) return finish(envelope);
        }
      } catch (err) {
        fail((err as Error).message);
      }
    });
    socket.on("error", (err) => fail(`geth IPC unreachable: ${err.message}`));
    socket.on("close", () => fail("geth IPC closed before responding"));
  });
}

/**
 * requestGethIpc for callers that treat no answer like an error answer.
 * @returns The node's result or error; never rejects.
 */
export async function callGethIpc(
  socketPath: string,
  method: string,
  params: readonly unknown[],
  timeoutMs: number,
): Promise<JsonRpcEnvelope> {
  try {
    return await requestGethIpc(socketPath, method, params, timeoutMs);
  } catch (err) {
    return internalErrorEnvelope((err as Error).message);
  }
}
