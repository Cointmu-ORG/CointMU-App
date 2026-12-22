import { describe, expect, it } from "vitest";
import {
  checkKeyLiveness,
  type LivenessReader,
  type LivenessSubject,
} from "./livenessCheck";

const PUBKEY = `0x${"ab".repeat(48)}`;
const EPOCH_MS = 192_000;
const CURRENT = 2808;
const FAR_FUTURE = "18446744073709551615";
/** Measured on the devnet 2026-12-22 (plan, "Measured before the plan"). */
const ONLINE_SOURCE = 302_876n;
const OFFLINE_SOURCE = -302_525n;

const SUBJECT: LivenessSubject = {
  pubkey: PUBKEY,
  currentEpoch: CURRENT,
  epochStartMs: (epoch) => epoch * EPOCH_MS,
  notBeforeMs: 0,
};

interface FakeChain {
  validator?: { index: string; status: string; activation: number } | null;
  finalized?: number;
  source?: bigint;
  /** Slots where the key is the proposer, and whether each has a block. */
  proposals?: Readonly<Record<number, boolean>>;
  isLive?: boolean;
  /** A read that fails, by name. */
  fails?: string;
}

function reader(
  id: string,
  chain: FakeChain = {},
): LivenessReader & {
  readonly calls: string[];
} {
  const calls: string[] = [];
  const read = <T>(name: string, value: T): Promise<T> => {
    calls.push(name);
    return chain.fails === name
      ? Promise.reject(new Error(`${name} failed`))
      : Promise.resolve(value);
  };
  const validator =
    chain.validator === undefined
      ? { index: "56", status: "active_ongoing", activation: 0 }
      : chain.validator;
  return {
    id,
    calls,
    finalizedEpoch: () => read("finalized", chain.finalized ?? CURRENT - 2),
    validator: () =>
      read(
        "validator",
        validator === null
          ? null
          : {
              index: validator.index,
              status: validator.status,
              activationEpoch: validator.activation,
              exitEpoch: Number(FAR_FUTURE),
            },
      ),
    sourceReward: (epoch) =>
      read(`reward:${epoch}`, chain.source ?? OFFLINE_SOURCE),
    proposerSlots: (epoch) =>
      read(
        `proposer:${epoch}`,
        Object.keys(chain.proposals ?? {})
          .map(Number)
          .filter((slot) => Math.floor(slot / 32) === epoch),
      ),
    hasBlock: (slot) => read(`block:${slot}`, chain.proposals?.[slot] ?? false),
    isLive: (epoch) => read(`live:${epoch}`, chain.isLive ?? false),
  };
}

const twoOf = (chain: FakeChain = {}, other: FakeChain = chain) => [
  reader("gw-a", chain),
  reader("gw-b", other),
];

describe("checkKeyLiveness (design 3.3 guard 3, L2-L3)", () => {
  it("is clear when the key missed every duty, on both gateways", async () => {
    expect(await checkKeyLiveness(twoOf(), SUBJECT)).toEqual({
      kind: "clear",
      rewardsEpoch: CURRENT - 2,
      finalizedEpoch: CURRENT - 2,
    });
  });

  it.each([
    ["a positive source reward (measured online)", { source: ONLINE_SOURCE }],
    ["a source reward of 0 (inactivity leak)", { source: 0n }],
    [
      "a block at its proposer slot",
      { proposals: { [CURRENT * 32 - 5]: true } },
    ],
    ["liveness", { isLive: true }],
  ])("is live on %s from one gateway", async (_, chain) => {
    const result = await checkKeyLiveness(twoOf({}, chain), SUBJECT);

    expect(result).toEqual({ kind: "live", by: "gw-b" });
  });

  it("is not live for a proposer slot without a block", async () => {
    const result = await checkKeyLiveness(
      twoOf({ proposals: { [CURRENT * 32 - 5]: false } }),
      SUBJECT,
    );

    expect(result.kind).toBe("clear");
  });

  it("reads rewards for current-2, proposers for current-2 to current, liveness for current-1 and current", async () => {
    const readers = twoOf();

    await checkKeyLiveness(readers, SUBJECT);

    expect(readers[0].calls).toEqual(
      expect.arrayContaining([
        `reward:${CURRENT - 2}`,
        `proposer:${CURRENT - 2}`,
        `proposer:${CURRENT - 1}`,
        `proposer:${CURRENT}`,
        `live:${CURRENT - 1}`,
        `live:${CURRENT}`,
      ]),
    );
    expect(readers[0].calls).not.toContain(`reward:${CURRENT - 1}`);
  });

  it("skips the epochs that began before our own last run ended (L4)", async () => {
    const readers = twoOf({ source: ONLINE_SOURCE, isLive: true });
    // Our Nimbus ran until just after the current epoch began (a crash restart).
    const subject = { ...SUBJECT, notBeforeMs: CURRENT * EPOCH_MS + 1 };

    const result = await checkKeyLiveness(readers, subject);

    expect(result).toEqual({
      kind: "clear",
      rewardsEpoch: null,
      finalizedEpoch: CURRENT - 2,
    });
    expect(readers[0].calls).toEqual(
      expect.not.arrayContaining([`reward:${CURRENT - 2}`, `live:${CURRENT}`]),
    );
  });

  it("skips epochs before activation, where the reward is 0 (Review Focus 5)", async () => {
    const result = await checkKeyLiveness(
      twoOf({
        source: 0n,
        validator: {
          index: "9",
          status: "active_ongoing",
          activation: CURRENT,
        },
      }),
      SUBJECT,
    );

    expect(result).toEqual({
      kind: "clear",
      rewardsEpoch: null,
      finalizedEpoch: CURRENT - 2,
    });
  });

  it("is no-validator when neither gateway knows the key", async () => {
    const result = await checkKeyLiveness(twoOf({ validator: null }), SUBJECT);

    expect(result).toEqual({ kind: "no-validator" });
  });

  it.each(["exited_unslashed", "withdrawal_done"])(
    "is exited when both gateways say %s",
    async (status) => {
      const chain = { validator: { index: "56", status, activation: 0 } };

      expect(await checkKeyLiveness(twoOf(chain), SUBJECT)).toEqual({
        kind: "exited",
      });
    },
  );

  it("gives the lower finalized epoch", async () => {
    const result = await checkKeyLiveness(
      twoOf({ finalized: CURRENT - 2 }, { finalized: CURRENT - 4 }),
      SUBJECT,
    );

    expect(result).toMatchObject({ finalizedEpoch: CURRENT - 4 });
  });

  it.each([
    ["one gateway", [reader("gw-a")]],
    ["no gateway", []],
    ["a failed reward read", twoOf({}, { fails: `reward:${CURRENT - 2}` })],
    ["a failed liveness read", twoOf({}, { fails: `live:${CURRENT}` })],
    ["a failed validator read", twoOf({ fails: "validator" })],
    ["gateways that disagree on the validator", twoOf({}, { validator: null })],
    [
      "gateways that disagree on the index",
      twoOf(
        {},
        {
          validator: { index: "57", status: "active_ongoing", activation: 0 },
        },
      ),
    ],
  ])("is unchecked with %s (Review Focus 2)", async (_, readers) => {
    const result = await checkKeyLiveness(readers, SUBJECT);

    expect(result.kind).toBe("unchecked");
  });

  it("is live, not unchecked, when one gateway shows it live and the other fails", async () => {
    const result = await checkKeyLiveness(
      twoOf({ isLive: true }, { fails: "validator" }),
      SUBJECT,
    );

    expect(result).toEqual({ kind: "live", by: "gw-a" });
  });
});
