import {
  ValidatorKeyErrorCode,
  type ValidatorKeyResult,
} from "../../bridge/validator-keys";
import { ValidatorKeyError } from "../validatorKeys/validatorKeyError";

/** Only codes cross IPC; the log gets the error's kind, as a message may quote input. */
export async function answer<T>(
  work: () => T | Promise<T>,
): Promise<ValidatorKeyResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (error instanceof ValidatorKeyError) {
      return { ok: false, code: error.code };
    }
    const { name, code } = error as NodeJS.ErrnoException;
    console.error("[validator:ipc] Command failed:", name, code ?? "");
    return { ok: false, code: ValidatorKeyErrorCode.UNKNOWN };
  }
}

/**
 * Logs why a deposit or an exit was refused. Those messages name a check or a
 * server, never a secret; other validator commands must not use this.
 */
export async function logRefusal<T>(
  scope: "deposit" | "exit",
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ValidatorKeyError) {
      console.warn(`[validator:${scope}] Refused:`, error.code, error.message);
    }
    throw error;
  }
}

/** @returns An `answer` that runs one command at a time, in call order. */
export function answerInOrder(): typeof answer {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const result = last.then(() => answer(work));
    last = result;
    return result;
  };
}
