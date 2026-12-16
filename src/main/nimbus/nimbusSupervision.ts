import {
  decideNimbusExit,
  hasValidatorKeys,
  moveValidatorKeysToHold,
} from "./nimbusExit";
import type { NimbusHandle } from "./nimbusProcess";

/** Store map pubkey → key state (R9); phase 14 owns the other states. */
export const KEY_STATES_KEY = "validator.keyStates";
const BLOCKED = "blocked";

export interface NimbusSupervisionDeps {
  /** The Nimbus that was just started. */
  readonly first: NimbusHandle;
  /** `<userData>/node`. */
  readonly nodeRoot: string;
  /** Starts Nimbus again on the current ports; null when it cannot start. */
  readonly start: () => Promise<NimbusHandle | null>;
  /** resolveNimbusPorts: a port taken meanwhile must not fail the restart. */
  readonly rescanPorts: () => Promise<void>;
  readonly store: {
    get: (key: string) => unknown;
    set: (key: string, value: unknown) => void;
  };
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
  /** True once the app asked full mode to stop or a newer start replaced it. */
  readonly isStopping: () => boolean;
  /** Each restarted Nimbus, so a stop reaches the current one. */
  readonly onHandle: (handle: NimbusHandle) => void;
  /** Supervision has ended without a running Nimbus (NIMBUS_CRASHED). */
  readonly onGiveUp: (cause: unknown) => void;
}

function markBlocked(
  store: NimbusSupervisionDeps["store"],
  pubkeys: readonly string[],
): void {
  const stored = store.get(KEY_STATES_KEY);
  const states =
    typeof stored === "object" && stored !== null && !Array.isArray(stored)
      ? { ...(stored as Record<string, unknown>) }
      : {};
  for (const pubkey of pubkeys) states[pubkey] = BLOCKED;
  store.set(KEY_STATES_KEY, states);
}

/** Waits for one exit and acts on it; returns the next Nimbus, or null to end. */
async function handleExit(
  deps: NimbusSupervisionDeps,
  current: NimbusHandle,
  exitTimesMs: number[],
): Promise<NimbusHandle | null> {
  const code = await current.exited;
  const nowMs = deps.now();
  const action = decideNimbusExit({
    code,
    isIntentional: deps.isStopping(),
    hasKeys: await hasValidatorKeys(deps.nodeRoot),
    exitTimesMs,
    nowMs,
  });
  if (action.kind === "stopped") return null;
  if (action.kind === "give-up") {
    deps.onGiveUp(new Error(`Nimbus exited with ${code}, too often`));
    return null;
  }
  if (action.kind === "hold-keys-and-restart") {
    // A failed move throws: Nimbus must not restart with the key (R9).
    markBlocked(
      deps.store,
      await moveValidatorKeysToHold(deps.nodeRoot, nowMs),
    );
    console.warn("[nimbus:exit] Doppelganger exit; keys moved to hold");
  } else {
    exitTimesMs.push(nowMs);
    console.warn(`[nimbus:exit] Exit ${code}; restart in ${action.delayMs} ms`);
    await deps.sleep(action.delayMs);
  }
  if (deps.isStopping()) return null;
  await deps.rescanPorts();
  const next = await deps.start();
  if (next === null) {
    deps.onGiveUp(new Error("Nimbus could not be restarted"));
    return null;
  }
  // A stop or a newer start came during the restart: this Nimbus is late.
  if (deps.isStopping()) {
    await next.stop();
    return null;
  }
  deps.onHandle(next);
  return next;
}

/**
 * Watches Nimbus and acts on each exit (design 2.3, R9): an intended stop
 * ends supervision, exit 129 with a key holds the keys, other exits restart
 * with backoff until decideNimbusExit gives up.
 * @param deps - See NimbusSupervisionDeps.
 */
export function superviseNimbus(deps: NimbusSupervisionDeps): void {
  const exitTimesMs: number[] = [];
  const loop = async (): Promise<void> => {
    let current: NimbusHandle | null = deps.first;
    while (current !== null) {
      current = await handleExit(deps, current, exitTimesMs);
    }
  };
  loop().catch((err: unknown) => {
    console.error("[nimbus:exit] Supervision stopped:", err);
    deps.onGiveUp(err);
  });
}
