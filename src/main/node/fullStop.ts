import type { NimbusHandle } from "../nimbus/nimbusProcess";

/** The full-mode Nimbus from its spawn on, ready or not. */
let currentNimbus: NimbusHandle | null = null;
let isStopping = false;

/** @param handle - The Nimbus just spawned or restarted; null once gone. */
export function trackNimbus(handle: NimbusHandle | null): void {
  currentNimbus = handle;
}

/** @returns True once a full stop began: no start or restart may follow. */
export function isFullStopping(): boolean {
  return isStopping;
}

/** A new full start (launch or Retry) may run again. */
export function resetFullStop(): void {
  isStopping = false;
}

/**
 * Stops full mode in the reverse start order (design 2.3): Nimbus first
 * (interrupt, NIMBUS_GRACEFUL_TIMEOUT_MS, kill), then geth, only once Nimbus
 * has exited.
 * @param deps - The Nimbus (null when none started) and the geth stop.
 */
export async function stopFullNode(deps: {
  nimbus: NimbusHandle | null;
  stopGeth: () => Promise<void>;
}): Promise<void> {
  if (deps.nimbus !== null) await deps.nimbus.stop();
  await deps.stopGeth();
}

/**
 * Stops the tracked full node, also while it is still starting.
 * @param stopGeth - killGethProcess.
 */
export async function stopFullNodeNow(
  stopGeth: () => Promise<void>,
): Promise<void> {
  isStopping = true;
  await stopFullNode({ nimbus: currentNimbus, stopGeth });
  currentNimbus = null;
}
