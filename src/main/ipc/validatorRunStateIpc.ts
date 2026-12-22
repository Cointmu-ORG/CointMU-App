/**
 * The validator's run state for the UI, and the user's answer to the blocked
 * alert (phase 14 L8, L10). Enum values only cross; no argument comes in.
 */
import { ipcMain } from "electron";
import { VALIDATOR_RUN_CHANNELS as CHANNELS } from "../../bridge/ipc-channels";
import type { ValidatorRunState } from "../../bridge/validator-keys";
import { markOtherStopped } from "../validatorKeys/keyGuard";
import type { KeyStore } from "../validatorKeys/keyRecord";
import type { RunStateWatch } from "../validatorKeys/runStateWatch";
import { answer } from "./validatorAnswer";

export interface ValidatorRunStateIpcDeps {
  readonly store: KeyStore;
  readonly watch: RunStateWatch;
  /** See ValidatorPower. */
  readonly takeSleepMs: () => number | null;
}

function requireNoArguments(args: readonly unknown[]): void {
  if (args.length > 0) throw new TypeError("Expected no arguments");
}

/** @param deps - See ValidatorRunStateIpcDeps. */
export function registerValidatorRunStateHandlers(
  deps: ValidatorRunStateIpcDeps,
): void {
  ipcMain.handle(
    CHANNELS.GET_RUN_STATE,
    async (_, ...args: unknown[]): Promise<ValidatorRunState | null> => {
      requireNoArguments(args);
      return deps.watch.current();
    },
  );
  ipcMain.handle(CHANNELS.TAKE_SLEEP_MS, (_, ...args: unknown[]) => {
    requireNoArguments(args);
    return deps.takeSleepMs();
  });
  ipcMain.handle(CHANNELS.CONFIRM_OTHER_STOPPED, (_, ...args: unknown[]) => {
    requireNoArguments(args);
    return answer(async () => {
      if (markOtherStopped(deps.store)) await deps.watch.poll();
    });
  });
}
