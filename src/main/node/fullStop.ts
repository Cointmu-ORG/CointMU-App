import type { NimbusHandle } from "../nimbus/nimbusProcess";

/** The full-mode Nimbus from its spawn on, ready or not. */
let currentNimbus: NimbusHandle | null = null;
let isStopping = false;
let stopping: Promise<void> | null = null;
/** Counts full starts, so a loop of an earlier start knows it is over. */
let runId = 0;
/** Nimbus instances that spawned while a stop ran; the stop waits for them. */
let lateStops: Promise<void>[] = [];

/**
 * @param handle - The Nimbus just spawned or restarted; null once gone. One
 *   that arrives while a stop runs is stopped at once: its start missed the
 *   stop, and it must not outlive it (R7).
 */
export function trackNimbus(handle: NimbusHandle | null): void {
  if (handle !== null && isStopping) {
    lateStops.push(handle.stop());
    return;
  }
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

/**
 * @returns For the start running now: true once a stop began or a newer
 *   start replaced it, so its late steps and restarts stop.
 */
export function stopCheckForRun(): () => boolean {
  const id = runId;
  return () => isStopping || runId !== id;
}

/** @returns Settles once a running full stop has finished. */
export function whenFullStopped(): Promise<void> {
  return stopping ?? Promise.resolve();
}

/** A new full start (launch or Retry) may run again. */
export function resetFullStop(): void {
  isStopping = false;
  runId += 1;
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

async function stopTracked(stopGeth: () => Promise<void>): Promise<void> {
  await stopFullNode({ nimbus: currentNimbus, stopGeth });
  await Promise.all(lateStops);
}

/**
 * Stops the tracked full node, also while it is still starting. A stop
 * during a running one (a quit during a switch to light) joins it, so Nimbus
 * gets one interrupt and geth still stops after it.
 * @param stopGeth - killGethProcess.
 */
export function stopFullNodeNow(stopGeth: () => Promise<void>): Promise<void> {
  isStopping = true;
  stopping ??= stopTracked(stopGeth).finally(() => {
    currentNimbus = null;
    lateStops = [];
    stopping = null;
  });
  return stopping;
}
