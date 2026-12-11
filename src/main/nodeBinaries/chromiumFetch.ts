import { net, type IncomingMessage } from "electron";
import { NodeBinaryError, NodeBinaryErrorCode } from "./nodeBinaryError";

/** GitHub release downloads redirect once or twice to their storage host. */
export const MAX_REDIRECTS = 5;
const ALLOWED_PROTOCOL = "https:";

export interface FetchInit {
  readonly headers: Readonly<Record<string, string>>;
  readonly signal: AbortSignal;
}

/** The slice of fetch the downloader uses; injectable for tests. */
export type FetchLike = (url: string, init: FetchInit) => Promise<Response>;

function refuse(reason: string): NodeBinaryError {
  return new NodeBinaryError(NodeBinaryErrorCode.DOWNLOAD_FAILED, reason);
}

function isHttps(url: string): boolean {
  return URL.parse(url)?.protocol === ALLOWED_PROTOCOL;
}

/**
 * Electron types IncomingMessage by its events, not as a Readable.
 * shortcut: no backpressure (Electron types no pause/resume), so chunks queue
 * in memory when the disk is slower than the network; revisit if a download
 * ever outruns the disk.
 */
function bodyOf(incoming: IncomingMessage): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      incoming.on("data", (chunk) => controller.enqueue(new Uint8Array(chunk)));
      incoming.on("end", () => controller.close());
      incoming.on("error", (err) => controller.error(err));
      incoming.on("aborted", () => controller.error(new Error("aborted")));
    },
  });
}

function toResponse(incoming: IncomingMessage): Response {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    for (const item of [value].flat()) headers.append(name, item);
  }
  return new Response(bodyOf(incoming), {
    status: incoming.statusCode,
    headers,
  });
}

/**
 * GET over Chromium's network stack (net.request), so the system proxy
 * applies. net.fetch is not used: with redirect "manual" it rejects every
 * redirect (Electron 45), and "follow" cannot check each hop. Each hop must
 * be https, at most MAX_REDIRECTS of them; headers (Range) stay on the
 * request across hops.
 * @throws {NodeBinaryError} DOWNLOAD_FAILED for a refused url or redirect.
 */
export const chromiumFetch: FetchLike = (url, { headers, signal }) =>
  new Promise((resolve, reject) => {
    if (!isHttps(url)) {
      reject(refuse("Refused a download that is not https"));
      return;
    }
    // An abort listener added after the abort would never fire.
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    // The archive is checked and kept in .partial; Chromium need not cache it.
    const request = net.request({ url, redirect: "manual", cache: "no-store" });
    let hops = 0;
    const fail = (err: unknown): void => {
      request.abort();
      reject(err);
    };
    for (const [name, value] of Object.entries(headers)) {
      request.setHeader(name, value);
    }
    request.on("redirect", (_status, _method, redirectUrl) => {
      hops += 1;
      if (hops > MAX_REDIRECTS) return fail(refuse("Too many redirects"));
      if (!isHttps(redirectUrl))
        return fail(refuse("Refused a redirect that is not https"));
      request.followRedirect();
    });
    request.on("response", (response) => {
      try {
        resolve(toResponse(response));
      } catch {
        // Response refuses 204/205/304 and codes outside 200-599; thrown in
        // this listener it would be an uncaught exception in main.
        fail(new Error(`HTTP ${response.statusCode}`));
      }
    });
    request.on("error", reject);
    signal.addEventListener("abort", () => fail(signal.reason), { once: true });
    request.end();
  });
