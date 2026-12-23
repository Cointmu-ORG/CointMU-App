import { describe, expect, it } from "vitest";
import type { BeaconValidator } from "../../bridge/beacon";
import { type ExitReader, readExitSubject } from "./exitSubject";

const PUBKEY = `0x${"ab".repeat(48)}`;
const ADDRESS = `0x${"11".repeat(20)}`;
const FAR_FUTURE = "18446744073709551615";
const ACTIVATION_EPOCH = 100;
const EXIT_AGE_EPOCHS = 256;
const FIRST_EXIT_EPOCH = ACTIVATION_EPOCH + EXIT_AGE_EPOCHS;

type Fields = Partial<BeaconValidator["validator"]>;

const validator = (
  fields: Fields = {},
  status = "active_ongoing",
  index = "77",
): BeaconValidator => ({
  index,
  balance: "32000000000",
  status,
  validator: {
    pubkey: PUBKEY,
    effective_balance: "32000000000",
    slashed: false,
    activation_epoch: String(ACTIVATION_EPOCH),
    exit_epoch: FAR_FUTURE,
    withdrawable_epoch: FAR_FUTURE,
    withdrawal_credentials: `0x01${"00".repeat(11)}${ADDRESS.slice(2)}`,
    ...fields,
  },
});

const reader = (
  read: () => BeaconValidator[] | Promise<never>,
): ExitReader => ({
  validators: async () => read(),
  chainSpec: async () => ({
    slotDurationMs: 6000,
    slotsPerEpoch: 32,
    ejectionBalanceGwei: "16000000000",
    shardCommitteePeriod: EXIT_AGE_EPOCHS,
    minWithdrawabilityDelay: 256,
  }),
});
const down = reader(() => Promise.reject(new Error("ECONNREFUSED")));
const up = reader(() => [validator()]);
const code = (value: string) => expect.objectContaining({ code: value });

describe("readExitSubject", () => {
  it("names the validator from its first exit epoch on", async () => {
    await expect(
      readExitSubject([up, up], PUBKEY, FIRST_EXIT_EPOCH),
    ).resolves.toEqual({
      index: "77",
      pubkey: PUBKEY,
      withdrawalAddress: ADDRESS,
    });
  });

  it("refuses one epoch earlier", async () => {
    await expect(
      readExitSubject([up], PUBKEY, FIRST_EXIT_EPOCH - 1),
    ).rejects.toThrow(code("EXIT_TOO_EARLY"));
  });

  it("goes on with one server that answers", async () => {
    await expect(
      readExitSubject([down, up], "77", FIRST_EXIT_EPOCH),
    ).resolves.toMatchObject({ index: "77" });
  });

  it.each([
    ["no server", []],
    ["no answer", [down, down]],
  ])("refuses with %s", async (_case, readers) => {
    await expect(
      readExitSubject(readers, "77", FIRST_EXIT_EPOCH),
    ).rejects.toThrow(code("EXIT_UNCHECKED"));
  });

  it.each([
    ["key", validator({ pubkey: `0x${"cd".repeat(48)}` })],
    ["index", validator({}, "active_ongoing", "78")],
    [
      "withdrawal address",
      validator({ withdrawal_credentials: `0x01${"00".repeat(31)}` }),
    ],
  ])("refuses two servers that differ on the %s", async (_case, other) => {
    await expect(
      readExitSubject([up, reader(() => [other])], "77", FIRST_EXIT_EPOCH),
    ).rejects.toThrow(code("EXIT_UNCHECKED"));
  });

  it("refuses an answer about another validator than the one asked for", async () => {
    await expect(readExitSubject([up], "78", FIRST_EXIT_EPOCH)).rejects.toThrow(
      code("EXIT_UNCHECKED"),
    );
    await expect(
      readExitSubject([up], `0x${"cd".repeat(48)}`, FIRST_EXIT_EPOCH),
    ).rejects.toThrow(code("EXIT_UNCHECKED"));
  });

  it.each([
    ["unknown", []],
    [
      "pending",
      [validator({ activation_epoch: FAR_FUTURE }, "pending_queued")],
    ],
    ["exiting", [validator({}, "active_exiting")]],
    ["withdrawn", [validator({}, "withdrawal_done")]],
  ])("refuses a validator that is %s", async (_case, answer) => {
    await expect(
      readExitSubject([reader(() => answer)], "77", FIRST_EXIT_EPOCH),
    ).rejects.toThrow(code("EXIT_NOT_ACTIVE"));
  });

  it("has no withdrawal address for 0x00 credentials", async () => {
    const bls = reader(() => [
      validator({ withdrawal_credentials: `0x00${"12".repeat(31)}` }),
    ]);

    await expect(
      readExitSubject([bls], "77", FIRST_EXIT_EPOCH),
    ).resolves.toMatchObject({ withdrawalAddress: null });
  });
});
