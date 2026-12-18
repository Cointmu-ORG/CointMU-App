/**
 * Creating the validator key (docs/node-architecture-2.0.md 3.1): the new
 * mnemonic is shown once, checked with 3 words, then dropped. It lives only
 * in this session's closure, never on disk and never in a log. JavaScript
 * cannot zero a string, so dropping the reference is all a phrase gets.
 */
import { randomInt } from "node:crypto";
import {
  type CreateKeyDisplay,
  KeyOrigin,
  SlashingProtection,
  ValidatorKeyState,
} from "../../bridge/validator-keys";
import { inKeyFileOrder, writeActiveKeystore } from "./keyFiles";
import { setKeyStates, writeKeyRecord } from "./keyRecord";
import { assertNoKey, type KeyVault, sealKey } from "./keyVault";
import {
  deriveSigningKey,
  generateValidatorMnemonic,
  signingKeyPath,
} from "./mnemonic";
import { savePassword } from "./passwordStore";
import { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";

/** How long an unfinished creation keeps its mnemonic. */
export const CREATE_SESSION_TTL_MS = 15 * 60_000;
export const CHECK_WORD_COUNT = 3;
/** Wrong checks before the mnemonic is dropped. */
const MAX_CHECK_FAILURES = 3;
/** One validator per install (N14), so always the first key. */
const VALIDATOR_INDEX = 0;

interface Session {
  readonly phrase: string;
  readonly checkPositions: readonly number[];
  readonly timer: NodeJS.Timeout;
  failures: number;
}

export interface KeyCreation {
  /** Starts over with a new mnemonic; an earlier one is dropped. */
  begin(): CreateKeyDisplay;
  /**
   * Checks the 3 words, then writes the key.
   * @returns The public key.
   * @throws ValidatorKeyError NO_SESSION, CHECK_FAILED or KEY_EXISTS.
   */
  confirm(answers: readonly string[]): Promise<string>;
  cancel(): void;
}

function pickPositions(wordCount: number): number[] {
  const positions = new Set<number>();
  while (positions.size < CHECK_WORD_COUNT) positions.add(randomInt(wordCount));
  return [...positions].sort((a, b) => a - b);
}

function isCheckPassed(session: Session, answers: readonly string[]): boolean {
  const words = session.phrase.split(" ");
  return (
    answers.length === session.checkPositions.length &&
    session.checkPositions.every(
      (position, i) => words[position] === answers[i]?.trim().toLowerCase(),
    )
  );
}

async function writeCreatedKey(
  vault: KeyVault,
  phrase: string,
): Promise<string> {
  const sealed = await sealKey(
    deriveSigningKey(phrase, VALIDATOR_INDEX),
    signingKeyPath(VALIDATOR_INDEX),
  );
  return inKeyFileOrder(async () => {
    assertNoKey(vault);
    const stored = await savePassword(vault.passwords, sealed.password);
    await writeActiveKeystore(vault.nodeRoot, sealed.keystore);
    setKeyStates(vault.store, [sealed.pubkey], ValidatorKeyState.ACTIVE_HERE);
    writeKeyRecord(vault.store, {
      pubkey: sealed.pubkey,
      origin: KeyOrigin.CREATED,
      createdAtMs: vault.now(),
      slashingProtection: SlashingProtection.NEW_KEY,
      signingNotBeforeEpoch: null,
      ...stored,
    });
    return sealed.pubkey;
  });
}

export function createKeyCreation(vault: KeyVault): KeyCreation {
  let session: Session | null = null;

  const cancel = (): void => {
    if (session !== null) clearTimeout(session.timer);
    session = null;
  };

  return {
    begin() {
      assertNoKey(vault);
      cancel();
      const phrase = generateValidatorMnemonic();
      const words = phrase.split(" ");
      const checkPositions = pickPositions(words.length);
      const timer = setTimeout(cancel, CREATE_SESSION_TTL_MS);
      session = { phrase, checkPositions, timer, failures: 0 };
      return { words, checkPositions };
    },
    async confirm(answers) {
      const current = session;
      if (current === null) {
        throw new ValidatorKeyError(
          ValidatorKeyErrorCode.NO_SESSION,
          "No validator key creation is open",
        );
      }
      if (!isCheckPassed(current, answers)) {
        current.failures += 1;
        if (current.failures >= MAX_CHECK_FAILURES) cancel();
        throw new ValidatorKeyError(
          ValidatorKeyErrorCode.CHECK_FAILED,
          "The words do not match the mnemonic",
        );
      }
      cancel();
      return writeCreatedKey(vault, current.phrase);
    },
    cancel,
  };
}
