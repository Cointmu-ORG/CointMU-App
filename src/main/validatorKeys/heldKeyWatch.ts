/**
 * The check of a held key while the app runs (phase 14 L7): once per epoch,
 * so its clear epochs follow in a row, and a restart of full mode once the
 * release is due. The restart's own guard moves the key back (keyGuard.ts).
 */
import { ValidatorKeyState } from "../../bridge/validator-keys";
import { assessKey, type KeyGuardDeps, readRecordOrNone } from "./keyGuard";
import { readKeyState, setHoldReason, setKeyStates } from "./keyRecord";

export interface HeldKeyWatchDeps extends KeyGuardDeps {
  /** True while a full-mode Nimbus runs. */
  readonly isFullRunning: () => boolean;
  /** Restarts full mode (restartNodeByUser). */
  readonly restart: () => void;
}

/**
 * One check of the install's key, if it is held.
 * @param deps - See HeldKeyWatchDeps.
 */
export async function checkHeldKey(deps: HeldKeyWatchDeps): Promise<void> {
  const { store } = deps.vault;
  const record = readRecordOrNone(store);
  if (record === null) return;
  if (readKeyState(store, record.pubkey) !== ValidatorKeyState.HELD) return;
  const decision = await assessKey(deps, record);
  if (decision.kind === "hold") {
    setKeyStates(store, [record.pubkey], decision.state);
    setHoldReason(store, record.pubkey, decision.reason);
  }
  if (decision.kind === "release" && deps.isFullRunning()) deps.restart();
}

/**
 * Checks the held key once per epoch until stopped.
 * @param intervalMs - One epoch.
 * @param build - The deps of one check; null skips it (no chain parameters).
 * @returns Stops the watch.
 */
export function watchHeldKey(
  intervalMs: number,
  build: () => HeldKeyWatchDeps | null,
): () => void {
  let isChecking = false;
  const timer = setInterval(() => {
    const deps = build();
    if (deps === null || isChecking) return;
    isChecking = true;
    checkHeldKey(deps)
      .catch((err: unknown) => {
        console.error("[validator:watch] Held key check failed:", err);
      })
      .finally(() => {
        isChecking = false;
      });
  }, intervalMs);
  return () => clearInterval(timer);
}
