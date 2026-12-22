/**
 * EIP-3076 slashing protection files (docs/node-architecture-2.0.md 3.3).
 * Nimbus does the real import and export; the app only checks that a file
 * belongs to the key and the network before it keeps or hands it over.
 */
import { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";

const INTERCHANGE_VERSION = "5";
const DECIMAL = /^\d+$/;

export interface InterchangeSubject {
  /** `0x` and 96 hex characters. */
  readonly pubkey: string;
  readonly genesisValidatorsRoot: string;
}

type JsonObject = Readonly<Record<string, unknown>>;

interface Interchange {
  readonly metadata: JsonObject;
  readonly data: readonly unknown[];
}

function invalid(reason: string): ValidatorKeyError {
  return new ValidatorKeyError(
    ValidatorKeyErrorCode.INVALID_SLASHING_FILE,
    `Not a usable EIP-3076 file: ${reason}`,
  );
}

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null;

const isSameHex = (value: unknown, expected: string): boolean =>
  typeof value === "string" &&
  value.toLowerCase().replace(/^0x/, "") ===
    expected.toLowerCase().replace(/^0x/, "");

const isDecimal = (value: unknown): boolean =>
  typeof value === "string" && DECIMAL.test(value);

function isListOf(value: unknown, fields: readonly string[]): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (item) => isObject(item) && fields.every((f) => isDecimal(item[f])),
    )
  );
}

/** Parses the file and checks its version and network, not its keys. */
function parse(json: string, genesisValidatorsRoot: string): Interchange {
  let file: unknown;
  try {
    file = JSON.parse(json);
  } catch {
    throw invalid("not JSON");
  }
  if (!isObject(file) || !isObject(file.metadata)) throw invalid("no metadata");
  if (file.metadata.interchange_format_version !== INTERCHANGE_VERSION) {
    throw invalid("not version 5");
  }
  if (
    !isSameHex(file.metadata.genesis_validators_root, genesisValidatorsRoot)
  ) {
    throw invalid("another network");
  }
  if (!Array.isArray(file.data)) throw invalid("no data");
  return { metadata: file.metadata, data: file.data };
}

const entriesOf = (file: Interchange, pubkey: string): readonly JsonObject[] =>
  file.data.filter(
    (entry): entry is JsonObject =>
      isObject(entry) && isSameHex(entry.pubkey, pubkey),
  );

/**
 * @param json - The file's text.
 * @param subject - The key and the network it must cover.
 * @throws ValidatorKeyError INVALID_SLASHING_FILE unless it is version 5, of
 *   this network, and has a well-formed entry of this key.
 */
export function checkInterchange(
  json: string,
  subject: InterchangeSubject,
): void {
  const entries = entriesOf(
    parse(json, subject.genesisValidatorsRoot),
    subject.pubkey,
  );
  if (entries.length === 0) throw invalid("no entry of this key");
  const isWellFormed = entries.every(
    (entry) =>
      isListOf(entry.signed_blocks, ["slot"]) &&
      isListOf(entry.signed_attestations, ["source_epoch", "target_epoch"]),
  );
  if (!isWellFormed) throw invalid("a malformed entry of this key");
}

/**
 * Makes Nimbus's export name the key: Nimbus leaves out a key that never
 * signed, and then nothing in the file says which key it is about.
 * @param json - Nimbus's export; null when the key never ran here.
 * @param subject - The exported key and its network.
 * @returns The file to save.
 * @throws ValidatorKeyError INVALID_SLASHING_FILE for a malformed export.
 */
export function exportableInterchange(
  json: string | null,
  subject: InterchangeSubject,
): string {
  const file: Interchange =
    json === null
      ? {
          metadata: {
            interchange_format_version: INTERCHANGE_VERSION,
            genesis_validators_root: subject.genesisValidatorsRoot,
          },
          data: [],
        }
      : parse(json, subject.genesisValidatorsRoot);
  const noSignatures = {
    pubkey: subject.pubkey,
    signed_blocks: [],
    signed_attestations: [],
  };
  const data =
    entriesOf(file, subject.pubkey).length === 0
      ? [...file.data, noSignatures]
      : file.data;
  const result = JSON.stringify({ metadata: file.metadata, data }, null, 2);
  checkInterchange(result, subject);
  return result;
}

/** The newest signatures of a key; -1 where it signed nothing. */
export interface HighestSigned {
  readonly slot: bigint;
  readonly targetEpoch: bigint;
}

const NONE = -1n;

function highestOf(
  entries: readonly JsonObject[],
  list: string,
  field: string,
): bigint {
  let highest = NONE;
  for (const entry of entries) {
    for (const item of entry[list] as readonly JsonObject[]) {
      const value = BigInt(item[field] as string);
      if (value > highest) highest = value;
    }
  }
  return highest;
}

/**
 * @param json - An EIP-3076 file.
 * @param subject - The key and its network.
 * @returns The key's highest signed slot and attestation target epoch
 *   (phase 14: the import check and L13's "newer file").
 * @throws ValidatorKeyError INVALID_SLASHING_FILE as checkInterchange does.
 */
export function highestSigned(
  json: string,
  subject: InterchangeSubject,
): HighestSigned {
  checkInterchange(json, subject);
  const entries = entriesOf(
    parse(json, subject.genesisValidatorsRoot),
    subject.pubkey,
  );
  return {
    slot: highestOf(entries, "signed_blocks", "slot"),
    targetEpoch: highestOf(entries, "signed_attestations", "target_epoch"),
  };
}
