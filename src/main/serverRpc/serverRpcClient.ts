import type { JsonRpcEnvelope, ServerReachability } from "../../bridge/types";
import { isServerReadMethod } from "./readMethods";

/** How long one server gets to answer before the next one is tried. */
export const SERVER_TIMEOUT_MS = 3_000;
const JSON_RPC_METHOD_NOT_FOUND = -32601;
const JSON_RPC_INTERNAL_ERROR = -32603;
const JSON_RPC_VERSION = "2.0";
const READ_ONLY_MESSAGE = "is not available: this version only reads";
/** One slow or lost call must not replace every page with the notice. */
const FAILED_CALLS_UNTIL_UNREACHABLE = 2;
const HTTP_PAYLOAD_TOO_LARGE = 413;
const HTTP_TOO_MANY_REQUESTS = 429;
/** The server is up and refuses this one request. */
const REFUSED_STATUSES: readonly number[] = [
  HTTP_PAYLOAD_TOO_LARGE,
  HTTP_TOO_MANY_REQUESTS,
];

/** No configured server answered. */
export class ServerUnreachableError extends Error {
  override readonly name = "ServerUnreachableError";
}

/** A request carried a method outside the read allowlist. */
export class ServerMethodRefusedError extends Error {
  override readonly name = "ServerMethodRefusedError";
}

interface PostOptions {
  readonly body: unknown;
  readonly signal?: AbortSignal;
  readonly timeoutMs: number;
}

/** Marks a server that did not answer, so the next one is tried. */
const NO_ANSWER = Symbol("no answer");
/** Marks a server that is up but refused the request; the next one is tried. */
const REFUSED = Symbol("refused");

function errorEnvelope(code: number, message: string): JsonRpcEnvelope {
  return { error: { code, message } };
}

function methodOf(request: unknown): string {
  if (typeof request !== "object" || request === null) return "";
  const { method } = request as { method?: unknown };
  return typeof method === "string" ? method : "";
}

function toEnvelope(reply: unknown): JsonRpcEnvelope {
  if (typeof reply !== "object" || reply === null) {
    return errorEnvelope(
      JSON_RPC_INTERNAL_ERROR,
      "server sent no JSON-RPC reply",
    );
  }
  const { result, error } = reply as { result?: unknown; error?: unknown };
  if (typeof error === "object" && error !== null) {
    const { code, message, data } = error as Record<string, unknown>;
    return {
      error: {
        code: typeof code === "number" ? code : JSON_RPC_INTERNAL_ERROR,
        message: typeof message === "string" ? message : "server error",
        ...(data === undefined ? {} : { data }),
      },
    };
  }
  if ("result" in reply) return { result };
  return errorEnvelope(JSON_RPC_INTERNAL_ERROR, "server sent no result");
}

/**
 * JSON-RPC client over the CointMU servers' public RPC endpoints. Reads only:
 * any other method is refused before a request leaves the app. Endpoints are
 * tried in order, starting with the last one that answered.
 */
export class ServerRpcClient {
  private preferredIndex = 0;
  private nextRequestId = 1;
  private failedCalls = 0;
  private state: ServerReachability = "unknown";
  private readonly listeners = new Set<(state: ServerReachability) => void>();

  constructor(
    readonly urls: readonly string[],
    private readonly timeoutMs: number = SERVER_TIMEOUT_MS,
  ) {}

  /**
   * Sends one read call. Never rejects: a refused method, or no server
   * answering, comes back as an error envelope.
   */
  async call(
    method: string,
    params: unknown[] = [],
    timeoutMs: number = this.timeoutMs,
  ): Promise<JsonRpcEnvelope> {
    if (!isServerReadMethod(method)) {
      return errorEnvelope(
        JSON_RPC_METHOD_NOT_FOUND,
        `${method} ${READ_ONLY_MESSAGE}`,
      );
    }
    const body = {
      jsonrpc: JSON_RPC_VERSION,
      id: this.nextRequestId++,
      method,
      params,
    };
    try {
      return toEnvelope(await this.post({ body, timeoutMs }));
    } catch (err) {
      return errorEnvelope(JSON_RPC_INTERNAL_ERROR, (err as Error).message);
    }
  }

  /**
   * Posts a JSON-RPC batch and returns the parsed reply as is.
   * @throws ServerMethodRefusedError when a request is not a read.
   * @throws ServerUnreachableError when no server answers.
   */
  async postBatch(
    body: readonly unknown[],
    signal: AbortSignal,
  ): Promise<unknown> {
    const refused = body
      .map(methodOf)
      .find((method) => !isServerReadMethod(method));
    if (refused !== undefined) {
      throw new ServerMethodRefusedError(
        `${refused || "(no method)"} ${READ_ONLY_MESSAGE}`,
      );
    }
    return this.post({ body, signal, timeoutMs: this.timeoutMs });
  }

  reachability(): ServerReachability {
    return this.state;
  }

  /** Calls the listener on every change; returns the unsubscribe. */
  onReachabilityChange(
    listener: (state: ServerReachability) => void,
  ): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private async post(options: PostOptions): Promise<unknown> {
    let wasRefused = false;
    for (let offset = 0; offset < this.urls.length; offset++) {
      const index = (this.preferredIndex + offset) % this.urls.length;
      const reply = await this.postTo(this.urls[index] ?? "", options);
      if (reply === REFUSED) {
        wasRefused = true;
      } else if (reply !== NO_ANSWER) {
        this.preferredIndex = index;
        this.failedCalls = 0;
        this.setState("reachable");
        return reply;
      }
      options.signal?.throwIfAborted();
    }
    if (!wasRefused) this.countFailedCall();
    throw new ServerUnreachableError(
      `no CointMU server answered (${this.urls.length} configured)`,
    );
  }

  private async postTo(url: string, options: PostOptions): Promise<unknown> {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), options.timeoutMs);
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeout.signal])
      : timeout.signal;
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(options.body),
        signal,
      });
      if (REFUSED_STATUSES.includes(response.status)) return REFUSED;
      if (!response.ok) return NO_ANSWER;
      return (await response.json()) as unknown;
    } catch {
      // Down, timed out or not JSON: the next server gets the request.
      return NO_ANSWER;
    } finally {
      clearTimeout(timer);
    }
  }

  private countFailedCall(): void {
    this.failedCalls += 1;
    // Without servers there is nothing to wait for.
    if (
      this.urls.length === 0 ||
      this.failedCalls >= FAILED_CALLS_UNTIL_UNREACHABLE
    ) {
      this.setState("unreachable");
    }
  }

  private setState(next: ServerReachability): void {
    if (next === this.state) return;
    this.state = next;
    if (next === "unreachable") {
      console.warn("[server-rpc] No CointMU server answered");
    }
    for (const listener of this.listeners) listener(next);
  }
}
