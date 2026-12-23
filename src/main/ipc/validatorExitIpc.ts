/**
 * The exit commands of the renderer (design 3.5): a decimal validator index
 * or a signed transaction comes in, nothing else.
 */
import { ipcMain } from "electron";
import { VALIDATOR_EXIT_CHANNELS as CHANNELS } from "../../bridge/ipc-channels";
import type { AppExit } from "../validatorExit/appExit";
import { answerInOrder, answer, logRefusal } from "./validatorAnswer";
import { parseTransaction } from "./validatorDepositIpc";

/** The beacon chain's validator limit is 2^40, which has 13 digits. */
const VALIDATOR_INDEX = /^(?:0|[1-9]\d{0,12})$/;

function parseIndex(args: readonly unknown[]): string {
  const [index] = args;
  if (
    args.length === 1 &&
    typeof index === "string" &&
    VALIDATOR_INDEX.test(index)
  ) {
    return index;
  }
  throw new TypeError("Expected a validator index");
}

/**
 * Registers every exit channel.
 * @param exit - Both ways to exit.
 */
export function registerValidatorExitHandlers(exit: AppExit): void {
  // One at a time, so a double click never asks or sends twice at once.
  const inOrder = answerInOrder();
  const run = <T>(work: () => Promise<T>) =>
    inOrder(() => logRefusal("exit", work));
  ipcMain.handle(CHANNELS.SUBMIT, async (_, ...args: unknown[]) => {
    const index = parseIndex(args);
    return run(() => exit.submitKey(index));
  });
  ipcMain.handle(CHANNELS.WALLET_PREPARE, async (_, ...args: unknown[]) => {
    const index = parseIndex(args);
    return run(() => exit.wallet.prepare(index));
  });
  ipcMain.handle(CHANNELS.WALLET_SUBMIT, async (_, ...args: unknown[]) => {
    const raw = parseTransaction(args);
    return run(() => exit.wallet.submit(raw));
  });
  ipcMain.handle(CHANNELS.WALLET_CANCEL, () => answer(exit.wallet.cancel));
}
