/**
 * The deposit commands of the renderer (design 3.2): the kind of withdrawal
 * credentials and the signed transaction come in, nothing else.
 */
import { ipcMain } from "electron";
import { VALIDATOR_DEPOSIT_CHANNELS as CHANNELS } from "../../bridge/ipc-channels";
import { WithdrawalKind } from "../../bridge/validator-deposit";
import type { DepositSession } from "../validatorDeposit/depositSession";
import { ValidatorKeyError } from "../validatorKeys/validatorKeyError";
import { answer, answerInOrder } from "./validatorAnswer";

/** A signed deposit is about 550 bytes. */
const MAX_TRANSACTION_BYTES = 2048;
const HEX_PREFIX_LENGTH = 2;
const HEX_CHARS_PER_BYTE = 2;
const HEX_BYTES = /^0x(?:[0-9a-f]{2})+$/i;

function parseKind(args: readonly unknown[]): WithdrawalKind {
  const kind = Object.values(WithdrawalKind).find((known) => known === args[0]);
  if (args.length === 1 && kind !== undefined) return kind;
  throw new TypeError("Expected a kind of withdrawal credentials");
}

function parseTransaction(args: readonly unknown[]): string {
  const [raw] = args;
  const maxLength =
    HEX_PREFIX_LENGTH + HEX_CHARS_PER_BYTE * MAX_TRANSACTION_BYTES;
  if (
    args.length === 1 &&
    typeof raw === "string" &&
    raw.length <= maxLength &&
    HEX_BYTES.test(raw)
  ) {
    return raw;
  }
  throw new TypeError("Expected a signed transaction");
}

/** The messages of deposit refusals name a check or a server, never a secret. */
async function logRefusal<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ValidatorKeyError) {
      console.warn("[validator:deposit] Refused:", error.code, error.message);
    }
    throw error;
  }
}

/**
 * Registers every deposit channel.
 * @param session - The deposit flow of this run.
 */
export function registerValidatorDepositHandlers(
  session: DepositSession,
): void {
  // One at a time, so a double click never sends two deposits.
  const inOrder = answerInOrder();
  ipcMain.handle(CHANNELS.GET_STATE, async (_, ...args: unknown[]) => {
    if (args.length > 0) throw new TypeError("Expected no arguments");
    return answer(() => logRefusal(session.state));
  });
  ipcMain.handle(CHANNELS.PREPARE, async (_, ...args: unknown[]) => {
    const kind = parseKind(args);
    return inOrder(() => logRefusal(() => session.prepare(kind)));
  });
  ipcMain.handle(CHANNELS.SUBMIT, async (_, ...args: unknown[]) => {
    const raw = parseTransaction(args);
    return inOrder(() => logRefusal(() => session.submit(raw)));
  });
  ipcMain.handle(CHANNELS.CANCEL, () => answer(session.cancel));
}
