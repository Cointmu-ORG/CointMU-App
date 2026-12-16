import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { pipeline, Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";

const LOCALHOST_ADDR = "127.0.0.1";
/** The OS picks a free port. */
const EPHEMERAL_PORT = 0;
const ALLOWED_METHOD = "GET";

const HttpStatus = {
  FORBIDDEN: 403,
  METHOD_NOT_ALLOWED: 405,
  BAD_GATEWAY: 502,
} as const;

/**
 * The requests Nimbus 26.11.2 makes for a checkpoint start with
 * `--trusted-block-root` (trusted_node_sync.nim fetchCheckpointState): the
 * light-client bootstrap, updates and finality update that verify the root,
 * then the state at the verified slot. Task B6 confirms them on the devnet.
 */
export const CHECKPOINT_PATHS: readonly RegExp[] = [
  /^\/eth\/v1\/beacon\/light_client\/bootstrap\/0x[0-9a-f]{64}$/,
  /^\/eth\/v1\/beacon\/light_client\/updates\?start_period=\d+&count=\d+$/,
  /^\/eth\/v1\/beacon\/light_client\/finality_update$/,
  /^\/eth\/v2\/debug\/beacon\/states\/\d+$/,
];

export interface CheckpointProxyOptions {
  /** Takes the path; forwards through the gateway's pinned session. */
  readonly fetch: typeof fetch;
  readonly allowedPaths: readonly RegExp[];
}

export interface CheckpointProxy {
  /** `http://127.0.0.1:<port>`, for `--external-beacon-api-url`. */
  readonly url: string;
  readonly close: () => Promise<void>;
}

/** The reply headers Nimbus reads; Eth-Consensus-Version names an SSZ body's fork. */
const PASSED_HEADERS = ["content-type", "eth-consensus-version"] as const;

function passedHeaders(headers: Headers): Record<string, string> {
  const passed: Record<string, string> = {};
  for (const name of PASSED_HEADERS) {
    const value = headers.get(name);
    if (value !== null) passed[name] = value;
  }
  return passed;
}

function refuse(res: ServerResponse, status: number): void {
  res.writeHead(status).end();
}

async function forward(
  opts: CheckpointProxyOptions,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const path = req.url ?? "";
  if (req.method !== ALLOWED_METHOD) {
    return refuse(res, HttpStatus.METHOD_NOT_ALLOWED);
  }
  if (!opts.allowedPaths.some((pattern) => pattern.test(path))) {
    return refuse(res, HttpStatus.FORBIDDEN);
  }
  // A reply closed before it finished means Nimbus dropped its request.
  const upstream = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) upstream.abort();
  });
  let response: Response;
  try {
    const accept = req.headers.accept;
    response = await opts.fetch(path, {
      method: ALLOWED_METHOD,
      headers: accept === undefined ? {} : { Accept: accept },
      signal: upstream.signal,
    });
  } catch (err) {
    if (upstream.signal.aborted) return;
    console.warn("[full:checkpoint] %s not forwarded:", path, err);
    return refuse(res, HttpStatus.BAD_GATEWAY);
  }
  res.writeHead(response.status, passedHeaders(response.headers));
  if (response.body === null) return void res.end();
  // pipeline destroys the reply when the gateway's body fails mid-stream.
  // The DOM and node:stream/web typings of one runtime ReadableStream differ.
  const body = response.body as WebReadableStream<Uint8Array>;
  pipeline(Readable.fromWeb(body), res, (err) => {
    if (err) console.warn("[full:checkpoint] %s cut off:", path, err.message);
  });
}

/**
 * R14: a loopback proxy that lets Nimbus download its checkpoint through the
 * app's pinned gateway session, which Nimbus cannot use itself. GET only and
 * the paths in allowedPaths only; anything else is refused unforwarded.
 * @param opts - See CheckpointProxyOptions.
 * @returns The proxy's URL and its close, which also drops open requests.
 */
export async function startCheckpointProxy(
  opts: CheckpointProxyOptions,
): Promise<CheckpointProxy> {
  const server = createServer((req, res) => {
    void forward(opts, req, res);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(EPHEMERAL_PORT, LOCALHOST_ADDR, resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://${LOCALHOST_ADDR}:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
