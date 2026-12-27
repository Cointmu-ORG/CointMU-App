import { describe, expect, it } from "vitest";
import { gethAt, nimbusAt, sampleOf } from "./nodeSync.fixtures";
import { toStallProgress } from "./stallProgress";

const OPTIMISTIC = nimbusAt(1000, 0, true);

/** geth at block 50 of 100 under a Nimbus that waits for it. */
const behindAt = (more: Record<string, string> = {}, highest = 100) =>
  toStallProgress(
    sampleOf({
      gethSyncing: gethAt(50, highest, more),
      gethPeers: 2,
      nimbusSyncing: OPTIMISTIC,
    }),
  );

const keyOf = (progress: ReturnType<typeof toStallProgress>): string => {
  if (progress?.state !== "behind") throw new Error("not behind");
  return progress.progressKey;
};

describe("toStallProgress", () => {
  it.each([
    ["there is no check yet", null],
    [
      "Nimbus does not answer",
      sampleOf({ gethSyncing: gethAt(50, 100), nimbusSyncing: null }),
    ],
    [
      "the peer count is unknown",
      sampleOf({
        gethSyncing: gethAt(50, 100),
        nimbusSyncing: OPTIMISTIC,
        gethPeers: null,
      }),
    ],
  ])("says nothing when %s", (_why, sample) => {
    expect(toStallProgress(sample)).toBeNull();
  });

  it.each([
    ["answers", nimbusAt(1000, 0)],
    ["does not answer either", null],
  ])("is silent without an answer from geth while Nimbus %s", (_, nimbus) => {
    const sample = sampleOf({ gethSyncing: null, nimbusSyncing: nimbus });

    expect(toStallProgress(sample)).toEqual({ state: "silent" });
  });

  it("is behind with a higher target", () => {
    expect(behindAt()).toMatchObject({ state: "behind", peers: 2 });
  });

  it("counts the state download as movement, but not a moving target", () => {
    const before = keyOf(behindAt({ healedTrienodes: "0x1" }));

    expect(keyOf(behindAt({ healedTrienodes: "0x2" }))).not.toBe(before);
    expect(keyOf(behindAt({ healedTrienodes: "0x1" }, 200))).toBe(before);
  });

  it.each([
    ["is done", false],
    ["only builds indexes", gethAt(100, 0)],
  ])("is ok with a verified head once geth %s", (_what, gethSyncing) => {
    expect(toStallProgress(sampleOf({ gethSyncing }))).toEqual({ state: "ok" });
  });

  it("neither blames geth nor ends the sync while a validator can attest", () => {
    const sample = sampleOf({ gethSyncing: gethAt(50, 100) });

    expect(toStallProgress(sample)).toEqual({ state: "waiting" });
  });

  it.each([
    ["has no target yet", false],
    ["fetches headers", gethAt(0, 0)],
    ["only builds indexes", gethAt(100, 0)],
    ["has reached its target", gethAt(100, 100)],
  ])("is waiting while geth %s", (_what, gethSyncing) => {
    const sample = sampleOf({ gethSyncing, nimbusSyncing: OPTIMISTIC });

    expect(toStallProgress(sample)).toEqual({ state: "waiting" });
  });

  it("does not blame geth for a Nimbus that is behind (#258)", () => {
    const sample = sampleOf({ nimbusSyncing: nimbusAt(800, 200) });

    expect(toStallProgress(sample)).toEqual({ state: "waiting" });
  });
});
