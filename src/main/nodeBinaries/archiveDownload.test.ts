import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadArchive } from "./archiveDownload";
import type { FetchLike } from "./chromiumFetch";
import { NodeBinaryErrorCode } from "./nodeBinaryError";
import type { BinaryPin } from "./pins";

vi.mock("electron", () => ({ net: { request: vi.fn() } }));

const FIXTURE = Buffer.from("pinned-archive-bytes-".repeat(64));
const HALF = FIXTURE.length / 2;
const ARCHIVE_NAME = "geth-linux-amd64-1.17.11-8f1cb155.tar.gz";

function pinFor(bytes: Buffer, overrides: Partial<BinaryPin> = {}): BinaryPin {
  return {
    client: "geth",
    version: "1.17.11",
    forks: [],
    url: `https://downloads.example/builds/${ARCHIVE_NAME}`,
    archiveSha256: createHash("sha256").update(bytes).digest("hex"),
    archiveBytes: bytes.length,
    binaryPath: "geth",
    binarySha256: "0".repeat(64),
    ...overrides,
  };
}

interface SeenRequest {
  readonly url: string;
  readonly range: string | undefined;
}

/** Answers like a server that honours Range, unless told otherwise. */
function server(options: { ignoreRange?: boolean } = {}) {
  const seen: SeenRequest[] = [];
  const fetchImpl: FetchLike = async (url, { headers }) => {
    seen.push({ url, range: headers.Range });
    const start = /^bytes=(\d+)-$/.exec(headers.Range ?? "");
    if (start && !options.ignoreRange) {
      return new Response(FIXTURE.subarray(Number(start[1])), { status: 206 });
    }
    return new Response(FIXTURE, { status: 200 });
  };
  return { seen, fetchImpl };
}

/** A body that sends `bytes`, then stays open until the request is aborted. */
function stallingBody(bytes: Buffer, signal: AbortSignal): ReadableStream {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      signal.addEventListener("abort", () => controller.error(signal.reason));
    },
  });
}

let dir: string;
let archivePath: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "archive-download-"));
  archivePath = join(dir, ARCHIVE_NAME);
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("downloadArchive", () => {
  it("downloads and verifies", async () => {
    const { fetchImpl } = server();
    const path = await downloadArchive(pinFor(FIXTURE), {
      partialDir: dir,
      fetchImpl,
    });
    expect(path).toBe(archivePath);
    expect(await readFile(path)).toEqual(FIXTURE);
  });

  it("resumes from an existing partial", async () => {
    await writeFile(archivePath, FIXTURE.subarray(0, HALF));
    const { seen, fetchImpl } = server();
    await downloadArchive(pinFor(FIXTURE), { partialDir: dir, fetchImpl });
    expect(seen).toEqual([
      { url: pinFor(FIXTURE).url, range: `bytes=${HALF}-` },
    ]);
    expect(await readFile(archivePath)).toEqual(FIXTURE);
  });

  it("restarts when the server ignores Range", async () => {
    await writeFile(archivePath, FIXTURE.subarray(0, HALF));
    const { fetchImpl } = server({ ignoreRange: true });
    await downloadArchive(pinFor(FIXTURE), { partialDir: dir, fetchImpl });
    expect(await readFile(archivePath)).toEqual(FIXTURE);
  });

  it("resumes after a transport that followed a redirect", async () => {
    await writeFile(archivePath, FIXTURE.subarray(0, HALF));
    const { fetchImpl } = server();
    const redirected: FetchLike = (url, init) =>
      fetchImpl(url.replace("downloads.example", "storage.example"), init);
    await downloadArchive(pinFor(FIXTURE), {
      partialDir: dir,
      fetchImpl: redirected,
    });
    expect(await readFile(archivePath)).toEqual(FIXTURE);
  });

  it("deletes the archive and stops on a sha256 mismatch", async () => {
    const { seen, fetchImpl } = server();
    const pin = pinFor(FIXTURE, { archiveSha256: "f".repeat(64) });
    await expect(
      downloadArchive(pin, { partialDir: dir, fetchImpl }),
    ).rejects.toMatchObject({
      code: NodeBinaryErrorCode.VERIFICATION_FAILED,
      message: "Download failed verification",
    });
    await expect(stat(archivePath)).rejects.toThrow();
    expect(seen.length).toBe(1);
  });

  it("deletes a partial larger than the pinned size", async () => {
    await writeFile(archivePath, Buffer.concat([FIXTURE, FIXTURE]));
    const { seen, fetchImpl } = server();
    await expect(
      downloadArchive(pinFor(FIXTURE), { partialDir: dir, fetchImpl }),
    ).rejects.toMatchObject({ code: NodeBinaryErrorCode.VERIFICATION_FAILED });
    await expect(stat(archivePath)).rejects.toThrow();
    expect(seen.length).toBe(0);
  });

  it("aborts a stalled download and resumes on the next attempt", async () => {
    const seen: (string | undefined)[] = [];
    const fetchImpl: FetchLike = async (_url, { headers, signal }) => {
      seen.push(headers.Range);
      if (seen.length === 1) {
        return new Response(stallingBody(FIXTURE.subarray(0, HALF), signal), {
          status: 200,
        });
      }
      return new Response(FIXTURE.subarray(HALF), { status: 206 });
    };
    await downloadArchive(pinFor(FIXTURE), {
      partialDir: dir,
      fetchImpl,
      stallTimeoutMs: 50,
    });
    expect(seen).toEqual([undefined, `bytes=${HALF}-`]);
    expect(await readFile(archivePath)).toEqual(FIXTURE);
  });

  it("keeps a body that ended early and resumes it on the next attempt", async () => {
    const seen: (string | undefined)[] = [];
    const fetchImpl: FetchLike = async (_url, { headers }) => {
      seen.push(headers.Range);
      return seen.length === 1
        ? new Response(FIXTURE.subarray(0, HALF), { status: 200 })
        : new Response(FIXTURE.subarray(HALF), { status: 206 });
    };
    await downloadArchive(pinFor(FIXTURE), { partialDir: dir, fetchImpl });
    expect(seen).toEqual([undefined, `bytes=${HALF}-`]);
    expect(await readFile(archivePath)).toEqual(FIXTURE);
  });

  it("reports a body that keeps ending early as DOWNLOAD_FAILED, not tampering", async () => {
    const fetchImpl: FetchLike = async (_url, { headers }) =>
      headers.Range
        ? new Response(new Uint8Array(0), { status: 206 })
        : new Response(FIXTURE.subarray(0, HALF), { status: 200 });
    await expect(
      downloadArchive(pinFor(FIXTURE), { partialDir: dir, fetchImpl }),
    ).rejects.toMatchObject({ code: NodeBinaryErrorCode.DOWNLOAD_FAILED });
    expect((await stat(archivePath)).size).toBe(HALF);
  });

  it("gives up after maxAttempts and keeps the partial", async () => {
    await writeFile(archivePath, FIXTURE.subarray(0, HALF));
    let calls = 0;
    const fetchImpl: FetchLike = async () => {
      calls += 1;
      return new Response("busy", { status: 500 });
    };
    await expect(
      downloadArchive(pinFor(FIXTURE), {
        partialDir: dir,
        fetchImpl,
        maxAttempts: 2,
      }),
    ).rejects.toMatchObject({ code: NodeBinaryErrorCode.DOWNLOAD_FAILED });
    expect(calls).toBe(2);
    expect((await stat(archivePath)).size).toBe(HALF);
  });
});
