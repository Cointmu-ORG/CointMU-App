import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadArchive } from "./archiveDownload";
import type { FetchLike } from "./chromiumFetch";

vi.mock("electron", () => ({ net: { request: vi.fn() } }));

setFlagsFromString("--expose-gc");
const forceGc = runInNewContext("gc") as () => void;

const CHUNK_BYTES = 1024 * 1024;
const CHUNKS = 24;
const CHECK_AFTER = 20;
// Most chunks written before the check must be collectable by then.
const MIN_FREED = 10;
const FILL_BYTE = 7;

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "archive-memory-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("downloadArchive memory", () => {
  it("does not keep written chunks alive while the download runs", async () => {
    let freed = 0;
    const registry = new FinalizationRegistry(() => {
      freed += 1;
    });
    let sent = 0;
    let freedAtCheck = -1;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (sent === CHECK_AFTER) {
          forceGc();
          await new Promise((resolve) => setTimeout(resolve, 20));
          freedAtCheck = freed;
        }
        if (sent === CHUNKS) return controller.close();
        const chunk = new Uint8Array(CHUNK_BYTES).fill(FILL_BYTE);
        registry.register(chunk, sent);
        sent += 1;
        controller.enqueue(chunk);
      },
    });
    const expected = new Uint8Array(CHUNK_BYTES * CHUNKS).fill(FILL_BYTE);
    const fetchImpl: FetchLike = async () =>
      new Response(body, { status: 200 });
    await downloadArchive(
      {
        client: "nimbus",
        version: "26.11.2",
        forks: [],
        url: "https://downloads.example/big.tar.gz",
        archiveSha256: createHash("sha256").update(expected).digest("hex"),
        archiveBytes: expected.length,
        binaryPath: "nimbus_beacon_node",
        binarySha256: "0".repeat(64),
      },
      { partialDir: dir, fetchImpl },
    );
    expect(freedAtCheck).toBeGreaterThanOrEqual(MIN_FREED);
  });
});
