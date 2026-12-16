import type { NimbusHandle } from "../nimbus/nimbusProcess";

/** The full-mode Nimbus from its spawn on, ready or not. */
let currentNimbus: NimbusHandle | null = null;
let isStopping = false;
let stopping: Promise<void> | null = null;

/** @param handle - The Nimbus just spawned or restarted; null once gone. */
export function trackNimbus(handle: NimbusHandle | null): void {
  currentNimbus = handle;
}

/** @returns True while a full-mode Nimbus runs or starts. */
export function hasTrackedNimbus(): boolean {
  return currentNimbus !== null;
}

/** @returns True once a full stop began: no start or restart may follow. */
export function isFullStopping(): boolean {
  return isStopping;
}

/** @returns Settles once a running full stop has finished. */
export function whenFullStopped(): Promise<void> {
  return stopping ?? Promise.resolve();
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
 * Stops the tracked full node, also while it is still starting. A stop
 * during a running one (a quit during a switch to light) joins it, so Nimbus
 * gets one interrupt and geth still stops after it.
 * @param stopGeth - killGethProcess.
 */
export function stopFullNodeNow(stopGeth: () => Promise<void>): Promise<void> {
  isStopping = true;
  stopping ??= stopFullNode({ nimbus: currentNimbus, stopGeth }).finally(() => {
    currentNimbus = null;
    stopping = null;
  });
  return stopping;
}
