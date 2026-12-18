import { describe, expect, it, vi } from "vitest";
import { Wallet, type HDNodeWallet } from "ethers";
import {
  FETCH_FAILED,
  createAnnouncementService,
  parseAnnouncementConfig,
} from "./announcementService";
import { FeedRejectReason } from "./announcementFeed";
import { createPosScheduleService } from "./posScheduleService";
import { DEFAULT_POS_SCHEDULE } from "../../bridge/pos-schedule";

const ADMIN = Wallet.createRandom();
const NOW_MS = Date.parse("2026-12-02T12:00:00+07:00");
const FEED_URL = "https://bot.cointmu.net/v1/announcements";

const feedItem = (id: string, type = "info") => ({
  id,
  type,
  title: `Title ${id}`,
  message: "",
  platforms: ["desktop"],
  startAt: "2026-12-02T10:00:00+07:00",
  endAt: "2026-12-02T14:00:00+07:00",
  dismissible: true,
});

async function feedResponse(
  items: unknown[],
  signer: HDNodeWallet = ADMIN,
  extra: Record<string, unknown> = {},
): Promise<Response> {
  const payload = JSON.stringify({
    version: 1,
    issuedAt: "2026-12-02T11:30:00+07:00",
    items,
    ...extra,
  });
  const body = {
    payload,
    signature: await signer.signMessage(payload),
    signer: signer.address,
  };
  return new Response(JSON.stringify(body), { status: 200 });
}

function memoryStore() {
  const values = new Map<string, unknown>();
  return {
    get: (key: string) => values.get(key),
    set: (key: string, value: unknown) => values.set(key, value),
  };
}

function setup(responses: Array<Response | Error>) {
  const store = memoryStore();
  const onFailure = vi.fn();
  const onInvalidPosSwitch = vi.fn();
  const schedule = createPosScheduleService({
    store,
    onInvalid: onInvalidPosSwitch,
    onChange: vi.fn(),
    onDiscard: vi.fn(),
    now: () => NOW_MS,
  });
  const fetchFeed = vi.fn(async () => {
    const next = responses.shift();
    if (!next || next instanceof Error) throw next ?? new Error("no response");
    return next;
  });
  const service = createAnnouncementService({
    config: { feedUrl: FEED_URL, signerAddress: ADMIN.address },
    store,
    appVersion: "1.9.4",
    onFailure,
    onVerifiedFeed: schedule.applyFeed,
    fetchFeed: fetchFeed as unknown as typeof fetch,
    now: () => NOW_MS,
  });
  return { service, store, onFailure, schedule, onInvalidPosSwitch };
}

describe("createAnnouncementService", () => {
  it("lists nothing before the first fetch", () => {
    expect(setup([]).service.list()).toEqual([]);
  });

  it("lists the verified feed", async () => {
    const { service, onFailure } = setup([await feedResponse([feedItem("a")])]);

    await service.refresh();

    expect(service.list().map((a) => a.id)).toEqual(["a"]);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("shows nothing when the pinned fetch is refused, off campus or wrong key", async () => {
    const { service, onFailure } = setup([
      new TypeError("net::ERR_CERT_AUTHORITY_INVALID"),
    ]);

    await expect(service.refresh()).resolves.toBeUndefined();

    expect(service.list()).toEqual([]);
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(
      FETCH_FAILED,
      expect.any(TypeError),
    );
  });

  it("keeps the last good feed when a later fetch fails, and reports it", async () => {
    const { service, onFailure } = setup([
      await feedResponse([feedItem("a")]),
      new Error("offline"),
      new Response("bad gateway", { status: 502 }),
    ]);

    await service.refresh();
    await service.refresh();
    await service.refresh();

    expect(service.list().map((a) => a.id)).toEqual(["a"]);
    expect(onFailure.mock.calls.map(([reason]) => reason)).toEqual([
      FETCH_FAILED,
      FETCH_FAILED,
    ]);
  });

  it("knows whether the feed has ever answered", async () => {
    const { service } = setup([
      new Error("offline"),
      await feedResponse([]),
      new Error("offline"),
    ]);

    await service.refresh();
    expect(service.hasVerifiedFeed()).toBe(false);

    await service.refresh();
    await service.refresh();
    expect(service.hasVerifiedFeed()).toBe(true);
  });

  it("ignores a feed signed by another key", async () => {
    const { service, onFailure } = setup([
      await feedResponse([feedItem("a")], Wallet.createRandom()),
    ]);

    await service.refresh();

    expect(service.list()).toEqual([]);
    expect(onFailure).toHaveBeenCalledWith(
      FeedRejectReason.BAD_SIGNATURE,
      expect.any(Error),
    );
  });

  it("remembers a dismissal, and forgets it once the item leaves the feed", async () => {
    const { service, store } = setup([
      await feedResponse([feedItem("a"), feedItem("b")]),
      await feedResponse([feedItem("b")]),
    ]);
    await service.refresh();

    service.dismiss("a");
    service.dismiss("a");

    expect(service.list().map((x) => x.id)).toEqual(["b"]);
    expect(store.get("announcements.dismissed")).toEqual(["a"]);

    await service.refresh();

    expect(store.get("announcements.dismissed")).toEqual([]);
  });

  it.each([
    ["a warning", "w", "warning"],
    ["an unknown id", "nope", "info"],
  ])("does not dismiss %s", async (_label, id, type) => {
    const { service, store } = setup([
      await feedResponse([feedItem("w", type)]),
    ]);
    await service.refresh();

    service.dismiss(id);

    expect(store.get("announcements.dismissed")).toEqual([]);
  });
});

const KIB = 1024;
const CHUNK_BYTES = 64 * KIB;
const FEED_LIMIT_BYTES = 256 * KIB;

/** An endless body of 64 KiB chunks that counts how many were pulled. */
function endlessBody() {
  const pulls = { count: 0 };
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        pulls.count += 1;
        controller.enqueue(new Uint8Array(CHUNK_BYTES).fill(0x20));
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, pulls };
}

describe("PoS schedule from the feed", () => {
  const SWITCH_AT = "2027-02-01T00:00:00+07:00";

  it("ignores an invalid posSwitch but still lists the items", async () => {
    const { service, schedule, onInvalidPosSwitch } = setup([
      await feedResponse([feedItem("a")], ADMIN, {
        posSwitch: { switchAt: "next month" },
      }),
    ]);

    await service.refresh();

    expect(service.list().map((a) => a.id)).toEqual(["a"]);
    expect(onInvalidPosSwitch).toHaveBeenCalledOnce();
    expect(schedule.get()).toEqual(DEFAULT_POS_SCHEDULE);
  });

  it("keeps the stored override while the feed is offline", async () => {
    const { service, schedule, onFailure } = setup([
      await feedResponse([], ADMIN, { posSwitch: { switchAt: SWITCH_AT } }),
      new Error("offline"),
    ]);
    await service.refresh();

    await service.refresh();

    expect(onFailure).toHaveBeenCalledWith(FETCH_FAILED, expect.any(Error));
    expect(schedule.get().switchAtMs).toBe(Date.parse(SWITCH_AT));
  });

  it("never applies posSwitch from a feed signed by another key", async () => {
    const { service, schedule } = setup([
      await feedResponse([], Wallet.createRandom(), {
        posSwitch: { switchAt: null },
      }),
    ]);

    await service.refresh();

    expect(schedule.get()).toEqual(DEFAULT_POS_SCHEDULE);
  });
});

describe("feed size limit", () => {
  it("stops reading a body once it passes 256 KiB", async () => {
    const { stream, pulls } = endlessBody();
    const { service, onFailure } = setup([new Response(stream)]);

    await service.refresh();

    expect(onFailure).toHaveBeenCalledWith(
      FETCH_FAILED,
      expect.objectContaining({ message: expect.stringMatching(/over/) }),
    );
    expect(pulls.count).toBe(FEED_LIMIT_BYTES / CHUNK_BYTES + 1);
  });

  it("refuses an oversized Content-Length without reading the body", async () => {
    const { stream, pulls } = endlessBody();
    const response = new Response(stream, {
      headers: { "content-length": String(FEED_LIMIT_BYTES + 1) },
    });
    const { service, onFailure } = setup([response]);

    await service.refresh();

    expect(onFailure).toHaveBeenCalledWith(
      FETCH_FAILED,
      expect.objectContaining({
        message: expect.stringMatching(/Content-Length/),
      }),
    );
    expect(pulls.count).toBe(0);
  });

  it("reads a feed split across chunks", async () => {
    const whole = await (await feedResponse([feedItem("a")])).text();
    const bytes = new TextEncoder().encode(whole);
    const middle = Math.floor(bytes.length / 2);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, middle));
        controller.enqueue(bytes.slice(middle));
        controller.close();
      },
    });
    const { service, onFailure } = setup([new Response(stream)]);

    await service.refresh();

    expect(onFailure).not.toHaveBeenCalled();
    expect(service.list().map((a) => a.id)).toEqual(["a"]);
  });
});

describe("parseAnnouncementConfig", () => {
  it("is off when nothing is configured", () => {
    expect(parseAnnouncementConfig(undefined, "")).toBeNull();
  });

  it("accepts an https URL and an address", () => {
    expect(parseAnnouncementConfig(FEED_URL, ADMIN.address)).toEqual({
      feedUrl: FEED_URL,
      signerAddress: ADMIN.address,
    });
  });

  it.each([
    ["an http URL", "http://bot.cointmu.net/v1/announcements", ADMIN.address],
    ["no signer", FEED_URL, ""],
    ["a signer that is not an address", FEED_URL, "0x1234"],
    ["no URL", "", ADMIN.address],
  ])("rejects %s", (_label, url, signer) => {
    expect(() => parseAnnouncementConfig(url, signer)).toThrow();
  });
});
