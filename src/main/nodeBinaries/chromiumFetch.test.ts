import { EventEmitter } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadArchive } from "./archiveDownload";
import { chromiumFetch, MAX_REDIRECTS } from "./chromiumFetch";
import { NodeBinaryErrorCode } from "./nodeBinaryError";
import type { BinaryPin } from "./pins";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("electron", () => ({ net: { request } }));

const ARCHIVE_URL = "https://downloads.example/a.tar.gz";

/** A stand-in for Electron's ClientRequest; `script` runs once end() is called. */
class FakeRequest extends EventEmitter {
  readonly headers: Record<string, string> = {};
  followed = 0;
  isAborted = false;

  constructor(private readonly script: (req: FakeRequest) => void) {
    super();
  }

  setHeader(name: string, value: string): void {
    this.headers[name] = value;
  }

  followRedirect(): void {
    this.followed += 1;
  }

  abort(): void {
    this.isAborted = true;
  }

  end(): void {
    queueMicrotask(() => this.script(this));
  }

  redirectTo(url: string): void {
    this.emit("redirect", 302, "GET", url, { location: [url] });
  }

  respond(statusCode: number, body: string): void {
    const incoming = Object.assign(new PassThrough(), {
      statusCode,
      statusMessage: "",
      headers: { "content-length": String(body.length) },
    });
    this.emit("response", incoming);
    incoming.end(body);
  }
}

function useFakeRequest(script: (req: FakeRequest) => void): FakeRequest[] {
  const made: FakeRequest[] = [];
  request.mockImplementation(() => {
    const req = new FakeRequest(script);
    made.push(req);
    return req;
  });
  return made;
}

function fetchArchive(headers: Record<string, string> = {}) {
  return chromiumFetch(ARCHIVE_URL, {
    headers,
    signal: new AbortController().signal,
  });
}

beforeEach(() => request.mockReset());

describe("chromiumFetch", () => {
  it.each([204, 304, 199])(
    "rejects an HTTP %i answer instead of throwing in the listener",
    async (status) => {
      const made = useFakeRequest((r) => r.respond(status, ""));
      await expect(fetchArchive()).rejects.toThrow(`HTTP ${status}`);
      expect(made[0].isAborted).toBe(true);
    },
  );

  it("asks net.request with manual redirects and no HTTP cache", async () => {
    useFakeRequest((req) => req.respond(200, "ok"));
    const response = await fetchArchive();
    expect(request).toHaveBeenCalledWith({
      url: ARCHIVE_URL,
      redirect: "manual",
      cache: "no-store",
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });

  it("follows an https redirect and keeps the Range header", async () => {
    const made = useFakeRequest((r) => {
      r.redirectTo("https://storage.example/a.tar.gz?sig=1");
      if (r.followed === 1) r.respond(206, "tail");
    });
    const response = await fetchArchive({ Range: "bytes=4-" });
    expect(made[0].followed).toBe(1);
    expect(made[0].headers).toEqual({ Range: "bytes=4-" });
    expect(response.status).toBe(206);
    expect(await response.text()).toBe("tail");
  });

  it("refuses a redirect to http", async () => {
    const made = useFakeRequest((r) =>
      r.redirectTo("http://storage.example/a"),
    );
    await expect(fetchArchive()).rejects.toMatchObject({
      code: NodeBinaryErrorCode.DOWNLOAD_FAILED,
    });
    expect(made[0].followed).toBe(0);
    expect(made[0].isAborted).toBe(true);
  });

  it(`refuses hop ${MAX_REDIRECTS + 1}`, async () => {
    const made = useFakeRequest((r) => {
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        if (r.isAborted) return;
        r.redirectTo(`https://hop${hop}.example/a`);
      }
      r.respond(200, "never");
    });
    await expect(fetchArchive()).rejects.toMatchObject({
      code: NodeBinaryErrorCode.DOWNLOAD_FAILED,
    });
    expect(made[0].followed).toBe(MAX_REDIRECTS);
  });

  it("refuses a non-https start url without a request", async () => {
    useFakeRequest((r) => r.respond(200, "never"));
    await expect(
      chromiumFetch("http://downloads.example/a", {
        headers: {},
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: NodeBinaryErrorCode.DOWNLOAD_FAILED });
    expect(request).not.toHaveBeenCalled();
  });

  it("rejects an already aborted signal without a request", async () => {
    useFakeRequest((r) => r.respond(200, "never"));
    const controller = new AbortController();
    const reason = new Error("stopped");
    controller.abort(reason);
    await expect(
      chromiumFetch(ARCHIVE_URL, { headers: {}, signal: controller.signal }),
    ).rejects.toBe(reason);
    expect(request).not.toHaveBeenCalled();
  });
});

describe("downloadArchive default transport", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "chromium-fetch-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("goes through net.request when no fetchImpl is given", async () => {
    const body = "archive-bytes";
    const { createHash } = await import("node:crypto");
    const pin: BinaryPin = {
      client: "geth",
      version: "1.17.11",
      forks: [],
      url: ARCHIVE_URL,
      archiveSha256: createHash("sha256").update(body).digest("hex"),
      archiveBytes: body.length,
      binaryPath: "geth",
      binarySha256: "0".repeat(64),
    };
    useFakeRequest((r) => r.respond(200, body));
    await downloadArchive(pin, { partialDir: dir });
    expect(request).toHaveBeenCalledWith({
      url: ARCHIVE_URL,
      redirect: "manual",
      cache: "no-store",
    });
  });
});
