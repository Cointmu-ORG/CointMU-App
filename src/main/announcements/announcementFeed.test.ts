import { describe, expect, it } from "vitest";
import { Wallet, type HDNodeWallet } from "ethers";
import {
  FeedRejectReason,
  isOfficialLink,
  parseFeedItem,
  selectVisibleAnnouncements,
  verifyFeed,
  verifySignedFeed,
  type FeedItem,
  type ViewerContext,
} from "./announcementFeed";

const ADMIN = Wallet.createRandom();
const STRANGER = Wallet.createRandom();
const NOW_MS = Date.parse("2026-12-02T12:00:00+07:00");
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

const rawItem = (overrides: Record<string, unknown> = {}) => ({
  id: "a1",
  type: "maintenance",
  title: "Node maintenance",
  message: "RPC is down for an hour.",
  platforms: ["desktop", "mobile"],
  startAt: "2026-12-02T10:00:00+07:00",
  endAt: "2026-12-02T14:00:00+07:00",
  dismissible: true,
  ...overrides,
});

const payloadText = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify({
    version: 1,
    issuedAt: "2026-12-02T11:30:00+07:00",
    items: [rawItem()],
    ...overrides,
  });

async function signedFeed(text: string, signer: HDNodeWallet = ADMIN) {
  return {
    payload: text,
    signature: await signer.signMessage(text),
    signer: signer.address,
  };
}

const item = (overrides: Partial<FeedItem> = {}): FeedItem => ({
  ...(parseFeedItem(rawItem()) as FeedItem),
  ...overrides,
});

const context = (overrides: Partial<ViewerContext> = {}): ViewerContext => ({
  nowMs: NOW_MS,
  appVersion: "1.9.4",
  dismissedIds: new Set(),
  ...overrides,
});

describe("verifyFeed", () => {
  it("returns the items of a feed signed by the embedded address", async () => {
    const items = verifyFeed(
      await signedFeed(payloadText()),
      ADMIN.address.toLowerCase(),
      NOW_MS,
    );

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: "a1", type: "maintenance" });
  });

  it("passes on issuedAt and the raw posSwitch of a verified feed", async () => {
    const posSwitch = { switchAt: null };
    const feed = verifySignedFeed(
      await signedFeed(payloadText({ posSwitch })),
      ADMIN.address,
      NOW_MS,
    );

    expect(feed.issuedAtMs).toBe(Date.parse("2026-12-02T11:30:00+07:00"));
    expect(feed.posSwitch).toEqual(posSwitch);
    expect(feed.items).toHaveLength(1);
  });

  it("never reads posSwitch from a feed signed by another key", async () => {
    const forged = await signedFeed(
      payloadText({ posSwitch: { switchAt: null } }),
      STRANGER,
    );

    expect(() => verifySignedFeed(forged, ADMIN.address, NOW_MS)).toThrow(
      expect.objectContaining({ reason: FeedRejectReason.BAD_SIGNATURE }),
    );
  });

  it("rejects a feed signed by another key, whatever its signer field says", async () => {
    const forged = {
      ...(await signedFeed(payloadText(), STRANGER)),
      signer: ADMIN.address,
    };

    expect(() => verifyFeed(forged, ADMIN.address, NOW_MS)).toThrow(
      expect.objectContaining({ reason: FeedRejectReason.BAD_SIGNATURE }),
    );
  });

  it("rejects a payload changed after signing", async () => {
    const feed = await signedFeed(payloadText());
    const tampered = {
      ...feed,
      payload: feed.payload.replace("an hour", "a day"),
    };

    expect(() => verifyFeed(tampered, ADMIN.address, NOW_MS)).toThrow(
      expect.objectContaining({ reason: FeedRejectReason.BAD_SIGNATURE }),
    );
  });

  it.each([
    ["no signature", { payload: "{}" }, FeedRejectReason.BAD_ENVELOPE],
    [
      "a garbage signature",
      { payload: "{}", signature: "0x12" },
      FeedRejectReason.BAD_SIGNATURE,
    ],
    ["no body", null, FeedRejectReason.BAD_ENVELOPE],
  ])("rejects %s", (_label, body, reason) => {
    expect(() => verifyFeed(body, ADMIN.address, NOW_MS)).toThrow(
      expect.objectContaining({ reason }),
    );
  });

  it("rejects a signed payload of another version", async () => {
    const feed = await signedFeed(payloadText({ version: 2 }));

    expect(() => verifyFeed(feed, ADMIN.address, NOW_MS)).toThrow(
      expect.objectContaining({ reason: FeedRejectReason.BAD_PAYLOAD }),
    );
  });

  it("rejects a feed issued more than a day ago (replay)", async () => {
    const feed = await signedFeed(
      payloadText({ issuedAt: "2026-12-01T11:00:00+07:00" }),
    );

    expect(() => verifyFeed(feed, ADMIN.address, NOW_MS)).toThrow(
      expect.objectContaining({ reason: FeedRejectReason.STALE }),
    );
  });

  it("accepts a feed issued 5 minutes ahead (clock skew)", async () => {
    const feed = await signedFeed(
      payloadText({ issuedAt: new Date(NOW_MS + 5 * MINUTE_MS).toISOString() }),
    );

    expect(verifyFeed(feed, ADMIN.address, NOW_MS)).toHaveLength(1);
  });

  it("rejects a feed issued an hour ahead", async () => {
    const feed = await signedFeed(
      payloadText({ issuedAt: new Date(NOW_MS + HOUR_MS).toISOString() }),
    );

    expect(() => verifyFeed(feed, ADMIN.address, NOW_MS)).toThrow(
      expect.objectContaining({ reason: FeedRejectReason.FUTURE }),
    );
  });

  it("drops a malformed item and keeps the rest", async () => {
    const feed = await signedFeed(
      payloadText({
        items: [rawItem({ type: "promo" }), rawItem({ id: "a2" })],
      }),
    );

    expect(verifyFeed(feed, ADMIN.address, NOW_MS).map((i) => i.id)).toEqual([
      "a2",
    ]);
  });
});

describe("parseFeedItem", () => {
  it("never lets a warning be dismissed", () => {
    expect(parseFeedItem(rawItem({ type: "warning" }))?.isDismissible).toBe(
      false,
    );
  });

  it("keeps an official link and drops any other", () => {
    const official = "https://docs.cointmu.net/guide/maintenance";

    expect(parseFeedItem(rawItem({ link: official }))?.link).toBe(official);
    expect(
      parseFeedItem(rawItem({ link: "https://evil.example/" }))?.link,
    ).toBeNull();
  });

  it.each([
    ["a version that is not X.Y.Z", { minVersion: "1.9" }],
    ["an unreadable time", { endAt: "tomorrow" }],
    ["no id", { id: "" }],
  ])("rejects %s", (_label, overrides) => {
    expect(parseFeedItem(rawItem(overrides))).toBeNull();
  });
});

describe("isOfficialLink", () => {
  it.each([
    ["https://github.com/Cointmu-ORG/CointMU-App/releases", true],
    ["https://github.com/Cointmu-ORG.evil.com/", false],
    ["https://github.com/someone-else/repo", false],
    ["http://docs.cointmu.net/guide", false],
    ["https://docs.cointmu.net:8443/guide", false],
    ["https://user@docs.cointmu.net/guide", false],
    ["https://docs.cointmu.net/a/../../evil", false],
  ])("%s -> %s", (url, expected) => {
    expect(isOfficialLink(url)).toBe(expected);
  });
});

describe("selectVisibleAnnouncements", () => {
  const ids = (items: FeedItem[], ctx: ViewerContext = context()) =>
    selectVisibleAnnouncements(items, ctx).map((a) => a.id);

  it("shows a desktop item inside its time window", () => {
    expect(selectVisibleAnnouncements([item()], context())).toEqual([
      {
        id: "a1",
        type: "maintenance",
        title: "Node maintenance",
        message: "RPC is down for an hour.",
        link: null,
        isDismissible: true,
      },
    ]);
  });

  it("hides items for other platforms", () => {
    expect(ids([item({ platforms: ["mobile", "cli"] })])).toEqual([]);
  });

  it.each([
    ["not started", { startAtMs: NOW_MS + HOUR_MS }],
    ["ended", { endAtMs: NOW_MS }],
  ])("hides an item that has %s", (_label, overrides) => {
    expect(ids([item(overrides)])).toEqual([]);
  });

  it.each([
    ["1.9.4", "1.9.4", true],
    ["1.9.5", null, false],
    [null, "1.9.3", false],
    ["1.0.0", "2.0.0", true],
  ])("min %s max %s on 1.9.4 -> shown %s", (minVersion, maxVersion, shown) => {
    expect(ids([item({ minVersion, maxVersion })])).toEqual(
      shown ? ["a1"] : [],
    );
  });

  it("hides a dismissed item, but not a warning with that id", () => {
    const dismissed = context({ dismissedIds: new Set(["a1"]) });

    expect(ids([item()], dismissed)).toEqual([]);
    expect(
      ids([item({ type: "warning", isDismissible: false })], dismissed),
    ).toEqual(["a1"]);
  });
});
