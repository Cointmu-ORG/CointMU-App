import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createVerifiedKeystore,
  deriveSigningKey,
  generateValidatorMnemonic,
  publicKeyOf,
  signingKeyPath,
} from "../validatorKeys";
import { SCRYPT_TEST_TIMEOUT_MS } from "../validatorKeys/keyVault.fixtures";
import { sanitizeLocal } from "./localSanitizer";
import { REDACTED, sanitizeText } from "./sanitize";

const VALIDATOR_INDEX = 0;
const SIGNATURE_BYTES = 96;
const LONG_HEX = /[0-9a-f]{64,}/i;
// Made for each run, so no key is ever committed.
const PHRASE = generateValidatorMnemonic();
const WORDS = PHRASE.split(" ");
const SECRET = deriveSigningKey(PHRASE, VALIDATOR_INDEX);

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

/** Telemetry uses sanitizeText; log files and log copies use sanitizeLocal. */
const SANITIZERS = [
  ["telemetry", (text: string) => sanitizeText(text)],
  ["logs", sanitizeLocal],
] as const;

describe.each(SANITIZERS)("validator secrets in %s", (_, sanitize) => {
  it.each([
    ["plain", PHRASE],
    ["a JSON array", JSON.stringify(WORDS)],
    ["a numbered list", WORDS.map((w, i) => `${i + 1}. ${w}`).join(" ")],
    ["numbered lines", WORDS.map((w, i) => `${i + 1}) ${w}`).join("\n")],
    ["numbers only", WORDS.map((w, i) => `${i + 1} ${w}`).join("  ")],
  ])("redacts the validator mnemonic as %s", (_name, phrase) => {
    const result = sanitize(`[x] ${phrase} [/x]`);

    expect(result).toContain(REDACTED.MNEMONIC);
    expect(result.match(/[a-z]{3,}/g)).toEqual(
      REDACTED.MNEMONIC.match(/[a-z]{3,}/g),
    );
  });

  it.each([
    ["secret key", hex(SECRET)],
    ["public key", hex(publicKeyOf(SECRET))],
    ["signature", hex(randomBytes(SIGNATURE_BYTES))],
  ])("redacts a BLS %s with and without 0x", (_name, value) => {
    const result = sanitize(`a=${value} b=0x${value}`);

    expect(result).not.toContain(value);
    expect(result).not.toMatch(LONG_HEX);
  });

  const realScrypt = { timeout: SCRYPT_TEST_TIMEOUT_MS };
  it("leaves no long hex of a whole keystore", realScrypt, async () => {
    const keystore = await createVerifiedKeystore({
      secret: SECRET,
      password: hex(randomBytes(32)),
      path: signingKeyPath(VALIDATOR_INDEX),
    });

    expect(sanitize(JSON.stringify(keystore))).not.toMatch(LONG_HEX);
  });
});
