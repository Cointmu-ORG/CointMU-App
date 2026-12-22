import { describe, expect, it } from "vitest";
import {
  checkInterchange,
  exportableInterchange,
  highestSigned,
  type InterchangeSubject,
} from "./slashingInterchange";
import { ValidatorKeyErrorCode } from "./validatorKeyError";

const PUBKEY_HEX = "ab".repeat(48);
const ROOT = `0x${"4c".repeat(32)}`;
const SUBJECT: InterchangeSubject = {
  pubkey: `0x${PUBKEY_HEX}`,
  genesisValidatorsRoot: ROOT,
};
const ENTRY = {
  pubkey: SUBJECT.pubkey,
  signed_blocks: [{ slot: "81952" }],
  signed_attestations: [{ source_epoch: "2290", target_epoch: "3007" }],
};

function file(over: { version?: string; root?: string; data?: unknown } = {}) {
  return JSON.stringify({
    metadata: {
      interchange_format_version: over.version ?? "5",
      genesis_validators_root: over.root ?? ROOT,
    },
    data: "data" in over ? over.data : [ENTRY],
  });
}

describe("checkInterchange", () => {
  it.each([
    ["a file of this key", file()],
    ["a root and a pubkey in upper case", file().replaceAll("ab", "AB")],
    ["a pubkey without 0x", file({ data: [{ ...ENTRY, pubkey: PUBKEY_HEX }] })],
    ["more keys", file({ data: [{ ...ENTRY, pubkey: "0x00" }, ENTRY] })],
  ])("accepts %s", (_, json) => {
    expect(() => checkInterchange(json, SUBJECT)).not.toThrow();
  });

  it.each([
    ["no JSON", "{"],
    ["no object", "null"],
    ["version 4", file({ version: "4" })],
    ["another network", file({ root: `0x${"00".repeat(32)}` })],
    ["no data", file({ data: undefined })],
    ["only another key", file({ data: [{ ...ENTRY, pubkey: "0x00" }] })],
    [
      "a key without its attestations",
      file({ data: [{ ...ENTRY, signed_attestations: undefined }] }),
    ],
    [
      "a slot that is no number",
      file({ data: [{ ...ENTRY, signed_blocks: [{ slot: "x" }] }] }),
    ],
    [
      "an attestation without a target",
      file({
        data: [{ ...ENTRY, signed_attestations: [{ source_epoch: "1" }] }],
      }),
    ],
  ])("refuses %s", (_, json) => {
    expect(() => checkInterchange(json, SUBJECT)).toThrow(
      expect.objectContaining({
        code: ValidatorKeyErrorCode.INVALID_SLASHING_FILE,
      }),
    );
  });
});

describe("exportableInterchange", () => {
  it("makes a valid empty file for a key that never ran here", () => {
    const json = exportableInterchange(null, SUBJECT);

    expect(JSON.parse(json)).toEqual({
      metadata: {
        interchange_format_version: "5",
        genesis_validators_root: ROOT,
      },
      data: [
        { pubkey: SUBJECT.pubkey, signed_blocks: [], signed_attestations: [] },
      ],
    });
    expect(() => checkInterchange(json, SUBJECT)).not.toThrow();
  });

  it("names the key when Nimbus exports no entry for it", () => {
    const json = exportableInterchange(file({ data: [] }), SUBJECT);

    expect(() => checkInterchange(json, SUBJECT)).not.toThrow();
  });

  it("keeps the signing history Nimbus exported", () => {
    const json = exportableInterchange(file(), SUBJECT);

    expect(JSON.parse(json)).toEqual(JSON.parse(file()));
  });

  it("refuses an export of another network", () => {
    const other = file({ root: `0x${"00".repeat(32)}`, data: [] });

    expect(() => exportableInterchange(other, SUBJECT)).toThrow(
      expect.objectContaining({
        code: ValidatorKeyErrorCode.INVALID_SLASHING_FILE,
      }),
    );
  });
});

describe("highestSigned", () => {
  it("gives the highest slot and target epoch of the key", () => {
    const json = file({
      data: [
        {
          ...ENTRY,
          signed_blocks: [{ slot: "9" }, { slot: "81952" }, { slot: "100" }],
          signed_attestations: [
            { source_epoch: "1", target_epoch: "3007" },
            { source_epoch: "2", target_epoch: "12" },
          ],
        },
        {
          pubkey: `0x${"cd".repeat(48)}`,
          signed_blocks: [{ slot: "99999999" }],
          signed_attestations: [],
        },
      ],
    });

    expect(highestSigned(json, SUBJECT)).toEqual({
      slot: 81952n,
      targetEpoch: 3007n,
    });
  });

  it("gives -1 for a key that never signed", () => {
    const json = exportableInterchange(file({ data: [] }), SUBJECT);

    expect(highestSigned(json, SUBJECT)).toEqual({
      slot: -1n,
      targetEpoch: -1n,
    });
  });

  it("refuses a file without the key", () => {
    expect(() => highestSigned(file({ data: [] }), SUBJECT)).toThrow(
      expect.objectContaining({
        code: ValidatorKeyErrorCode.INVALID_SLASHING_FILE,
      }),
    );
  });
});
