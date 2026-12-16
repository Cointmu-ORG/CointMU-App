import { request } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHECKPOINT_PATHS, startCheckpointProxy } from "./checkpointProxy";

const ROOT = `0x${"ab".repeat(32)}`;
const BOOTSTRAP = `/eth/v1/beacon/light_client/bootstrap/${ROOT}`;

interface Reply {
  readonly status: number;
  readonly body: string;
  readonly contentType: string | undefined;
}

/** A raw request, so the test controls the method and the exact path. */
function send(url: string, path: string, method = "GET"): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request(`${url}${path}`, { method }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          body,
          contentType: res.headers["content-type"],
        }),
      );
    });
    req.on("error", reject);
    req.end();
  });
}

describe("startCheckpointProxy", () => {
  let close: (() => Promise<void>) | null = null;

  afterEach(async () => {
    await close?.();
    close = null;
  });

  async function start(fetch: typeof globalThis.fetch) {
    const proxy = await startCheckpointProxy({
      fetch,
      allowedPaths: CHECKPOINT_PATHS,
    });
    close = proxy.close;
    return proxy;
  }

  it("answers 405 to a non-GET", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const { url } = await start(fetch);

    const reply = await send(url, BOOTSTRAP, "POST");

    expect(reply.status).toBe(405);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("answers 403 to a path outside the allowlist", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const { url } = await start(fetch);

    const reply = await send(url, "/eth/v1/node/identity");

    expect(reply.status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("answers 403 to an allowed prefix with a traversal", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const { url } = await start(fetch);

    const reply = await send(url, `${BOOTSTRAP}/../../../node/identity`);

    expect(reply.status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("forwards an allowed GET through the given fetch with its status and body", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response('{"data":1}', {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const { url } = await start(fetch);

    const reply = await send(url, BOOTSTRAP);

    expect(fetch).toHaveBeenCalledWith(BOOTSTRAP, expect.anything());
    expect(reply).toEqual({
      status: 200,
      body: '{"data":1}',
      contentType: "application/json",
    });
  });

  it("passes on Eth-Consensus-Version, which tells Nimbus the fork of an SSZ body", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response("ssz", {
          status: 200,
          headers: {
            "Content-Type": "application/octet-stream",
            "Eth-Consensus-Version": "fulu",
            "Set-Cookie": "a=b",
          },
        }),
    );
    const { url } = await start(fetch);

    const headers = await new Promise<Record<string, unknown>>((resolve) => {
      request(`${url}${BOOTSTRAP}`, (res) => {
        res.resume();
        resolve(res.headers);
      }).end();
    });

    expect(headers["eth-consensus-version"]).toBe("fulu");
    expect(headers["set-cookie"]).toBeUndefined();
  });

  it("passes on a gateway's error status", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response("not found", { status: 404 }),
    );
    const { url } = await start(fetch);

    const reply = await send(url, BOOTSTRAP);

    expect(reply.status).toBe(404);
  });

  it("answers 502 when the gateway does not answer", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    const { url } = await start(fetch);

    const reply = await send(url, BOOTSTRAP);

    expect(reply.status).toBe(502);
  });

  it("drops the reply when the gateway's body fails mid-stream", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("partial"));
        controller.error(new Error("connection reset"));
      },
    });
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response(body, { status: 200 }),
    );
    const { url } = await start(fetch);

    await expect(send(url, BOOTSTRAP)).rejects.toThrow(/aborted|hang up/);
  });

  it("aborts the gateway request when Nimbus drops its own", async () => {
    let signal: AbortSignal | undefined;
    const fetch = vi.fn<typeof globalThis.fetch>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          signal = init?.signal ?? undefined;
          signal?.addEventListener("abort", () => reject(signal?.reason));
        }),
    );
    const { url } = await start(fetch);
    const req = request(`${url}${BOOTSTRAP}`);
    req.on("error", () => undefined);
    req.end();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());

    req.destroy();

    await vi.waitFor(() => expect(signal?.aborted).toBe(true));
  });

  it("does not abort a gateway request that was answered", async () => {
    let signal: AbortSignal | undefined;
    const fetch = vi.fn<typeof globalThis.fetch>(async (_input, init) => {
      signal = init?.signal ?? undefined;
      return new Response("ok", { status: 200 });
    });
    const { url } = await start(fetch);

    await send(url, BOOTSTRAP);

    expect(signal).toBeDefined();
    expect(signal?.aborted).toBe(false);
  });

  it("listens on 127.0.0.1 only", async () => {
    const { url } = await start(vi.fn<typeof globalThis.fetch>());

    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("refuses connections once closed", async () => {
    const { url, close: stop } = await start(vi.fn<typeof globalThis.fetch>());

    await stop();
    close = null;

    await expect(send(url, BOOTSTRAP)).rejects.toThrow(/ECONNREFUSED/);
  });
});

describe("CHECKPOINT_PATHS", () => {
  const allowed = (path: string) =>
    CHECKPOINT_PATHS.some((pattern) => pattern.test(path));

  it.each([
    BOOTSTRAP,
    "/eth/v1/beacon/light_client/updates?start_period=12&count=1",
    "/eth/v1/beacon/light_client/finality_update",
    "/eth/v2/debug/beacon/states/4096",
  ])("allows %s", (path) => {
    expect(allowed(path)).toBe(true);
  });

  it.each([
    "/eth/v1/beacon/light_client/bootstrap/0x12",
    "/eth/v1/beacon/light_client/updates?start_period=12&count=1&x=1",
    "/eth/v2/debug/beacon/states/head",
    "/eth/v1/keystores",
    "/eth/v1/node/identity",
  ])("refuses %s", (path) => {
    expect(allowed(path)).toBe(false);
  });
});
