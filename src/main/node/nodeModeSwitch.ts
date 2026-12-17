import {
  NodeBlockReason,
  NodeMode,
  SwitchRefusal,
  type FullModeAvailability,
  type SwitchResult,
} from "../../bridge/types";

/** A quit or a newer switch ended the start before it was ready. */
export const FULL_START_STOPPED = "stopped";

export type FullStartOutcome =
  NodeBlockReason | typeof FULL_START_STOPPED | null;

/** What the switch needs from main; nodeModeWiring.ts gives the real ones. */
export interface SwitchDeps {
  /** The runtime mode: what this run reaches the chain with. */
  readonly getMode: () => NodeMode;
  /** Changes the runtime mode and tells the windows. */
  readonly setMode: (mode: NodeMode) => void;
  /** Writes `node.mode`, the mode of the next launch. */
  readonly storeMode: (mode: NodeMode) => void;
  /** Tasks A2, B3, B4 and B5, before anything downloads or starts. */
  readonly checkAvailability: () => Promise<FullModeAvailability>;
  /** Shows the download size and asks; true when nothing is missing. */
  readonly askDownload: () => Promise<boolean>;
  /**
   * Starts the full stack; null once it is ready, FULL_START_STOPPED when a
   * stop ended it, else the block reason.
   */
  readonly startFull: () => Promise<FullStartOutcome>;
  /** Stops the full stack, Nimbus first (design 2.3). */
  readonly stopFull: () => Promise<void>;
  /** Keys in `validators/` and a Nimbus running them. */
  readonly isValidatorRunning: () => Promise<boolean>;
  /** The stack is ready: the local node may become the preferred source. */
  readonly onFullReady: () => void;
  /** Back in light mode: reads and the explorer index on the gateways. */
  readonly onLight: () => void;
}

export interface SwitchRequest {
  readonly target: NodeMode;
  /** Full to light: the user accepted that the validator goes offline. */
  readonly isConfirmed?: boolean;
}

const OK: SwitchResult = { ok: true };

/**
 * Runs the full stack and settles the mode on its result. A start that ends
 * after the user went back to light leaves everything to that switch.
 * @param onFailure - What a failure stores (R19).
 */
async function runFullStart(
  deps: SwitchDeps,
  startFull: () => Promise<FullStartOutcome>,
  onFailure: () => void,
): Promise<void> {
  deps.setMode(NodeMode.FULL);
  let reason: FullStartOutcome;
  try {
    reason = await startFull();
  } catch (err) {
    console.error("[node-mode] Full start threw:", err);
    reason = NodeBlockReason.FULL_START_FAILED;
  }
  // A quit keeps what was stored (C1: full only once ready); going light
  // already settled the mode.
  if (reason === FULL_START_STOPPED || deps.getMode() !== NodeMode.FULL) {
    return;
  }
  if (reason === null) {
    deps.storeMode(NodeMode.FULL);
    deps.onFullReady();
    return;
  }
  console.warn("[node-mode] Full mode not started, light mode runs:", reason);
  deps.setMode(NodeMode.LIGHT);
  onFailure();
  deps.onLight();
}

type StartFull = (
  startFull: () => Promise<FullStartOutcome>,
  onFailure: () => void,
) => Promise<void>;

async function switchToFull(
  deps: SwitchDeps,
  start: StartFull,
): Promise<SwitchResult> {
  if (deps.getMode() === NodeMode.FULL) return OK;
  const availability = await deps.checkAvailability();
  if (!availability.resources.isEnough) {
    return { ok: false, reason: SwitchRefusal.LOW_RESOURCES };
  }
  if (availability.refusal !== null) {
    return { ok: false, ...availability.refusal };
  }
  if (!(await deps.askDownload())) {
    return { ok: false, reason: SwitchRefusal.DOWNLOAD_DECLINED };
  }
  // R19: a failed switch leaves light mode and stores light.
  void start(deps.startFull, () => deps.storeMode(NodeMode.LIGHT));
  return OK;
}

async function switchToLight(
  deps: SwitchDeps,
  isConfirmed: boolean,
): Promise<SwitchResult> {
  if (deps.getMode() === NodeMode.LIGHT) {
    deps.storeMode(NodeMode.LIGHT);
    return OK;
  }
  if (!isConfirmed && (await deps.isValidatorRunning())) {
    return { ok: false, reason: SwitchRefusal.NEEDS_CONFIRMATION };
  }
  // Reads move to the gateways at once; the stack stops behind them.
  deps.setMode(NodeMode.LIGHT);
  deps.storeMode(NodeMode.LIGHT);
  void deps
    .stopFull()
    .catch((err: unknown) => {
      console.error("[node-mode] Full stop failed:", err);
    })
    .finally(() => {
      if (deps.getMode() === NodeMode.LIGHT) deps.onLight();
    });
  return OK;
}

/**
 * The live switch between light and full mode (Task C1). Requests run one
 * at a time and a start in flight is joined, so a double click or a Retry
 * during a switch never starts two stacks. A start does not hold up the
 * next request: going light during a start stops it.
 * @param deps - See SwitchDeps.
 * @returns The switch, and the launch or Retry start of full mode.
 */
export function createNodeModeSwitcher(deps: SwitchDeps) {
  let queue: Promise<unknown> = Promise.resolve();
  let current: { run: Promise<void>; isAbandoned: boolean } | null = null;
  const serialized = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };
  // A start the user left by going light is not joined: a new one runs
  // after it, so two stacks never start at once.
  const start: StartFull = (startFull, onFailure) => {
    if (current !== null && !current.isAbandoned) return current.run;
    const previous = current?.run ?? Promise.resolve();
    const entry = { run: Promise.resolve(), isAbandoned: false };
    entry.run = previous
      .then(() =>
        entry.isAbandoned
          ? undefined
          : runFullStart(deps, startFull, onFailure),
      )
      .finally(() => {
        if (current === entry) current = null;
      });
    current = entry;
    return entry.run;
  };
  const toLight = async (isConfirmed: boolean): Promise<SwitchResult> => {
    const result = await switchToLight(deps, isConfirmed);
    if (result.ok && current !== null) current.isAbandoned = true;
    return result;
  };
  return {
    /** @returns ok, or why the mode did not change. */
    switchTo: (req: SwitchRequest): Promise<SwitchResult> =>
      serialized(() =>
        req.target === NodeMode.FULL
          ? switchToFull(deps, start)
          : toLight(req.isConfirmed === true),
      ),
    /**
     * The launch-time start in full mode, and Retry after a failed one: a
     * failure runs light for the session and keeps the stored mode (R19).
     * @param startFull - The launch start (opens the startup gate) or the
     *   Retry start; neither downloads.
     */
    startKeepingStoredMode: (
      startFull: () => Promise<FullStartOutcome>,
    ): Promise<void> => start(startFull, () => undefined),
  };
}
