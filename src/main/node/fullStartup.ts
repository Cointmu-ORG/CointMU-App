import {
  NodeBlockReason,
  type FullModeRefusal,
  type UnsupportedForkInfo,
} from "../../bridge/types";
import type { NodeStartupSteps } from "../geth/process/nodeStartup";
import type { RoutedEndpoint } from "../network/gatewayHttp";
import type { NimbusCheckpoint } from "../nimbus/nimbusArgs";
import type { NimbusHandle } from "../nimbus/nimbusProcess";
import type { CheckpointResult } from "./checkpoint";
import type { CheckpointProxy } from "./checkpointProxy";

/**
 * How long Nimbus may take to answer its health endpoint (design 2.3). Task
 * A12 measured at most 8.3 s (Linux, first start with the checkpoint
 * download); the Task A12 rule would give 20 s, but the Windows real-run
 * measurement (Defender, real disk) waits for phase 19, so the 120 s stay.
 * An exiting Nimbus fails the start at once (exitBeforeReady).
 */
export const NIMBUS_READY_TIMEOUT_MS = 120_000;

/** The full-mode start steps; fullStartupWiring.ts gives the real ones. */
export interface FullStartupDeps {
  /** stopNodeOrphansAtStart: throws when an orphan survives the kill. */
  readonly stopOrphans: () => Promise<void>;
  /** checkFullModePreflight: a reason refuses full mode before anything runs. */
  readonly preflight: () => Promise<NodeBlockReason | null>;
  /** Binaries, node files, ports and the geth genesis (doc 2.3 step 2). */
  readonly prepare: () => Promise<void>;
  readonly spawnGeth: () => Promise<void>;
  /** @returns False when geth did not report ready in time. */
  readonly waitGethReady: () => Promise<boolean>;
  readonly stopGeth: () => Promise<void>;
  /**
   * Moves every key Nimbus may not load to hold/.
   * @throws When a key cannot be moved.
   */
  readonly guardKeys: () => Promise<void>;
  /** L9: an orphan may still run the key, so it goes to hold/. */
  readonly holdKeysForOrphan: () => Promise<void>;
  /** @returns null when the Nimbus binary failed its check. */
  readonly startNimbus: (
    checkpoint: NimbusCheckpoint | null,
  ) => Promise<NimbusHandle | null>;
  /** @throws When Nimbus is not healthy within NIMBUS_READY_TIMEOUT_MS. */
  readonly waitNimbusReady: () => Promise<void>;
  /** Supervises the ready Nimbus and keeps it for the stop. */
  readonly onNimbusStarted: (handle: NimbusHandle) => void;
  /** The fork goes with FORK_UNSUPPORTED, for the banner's text. */
  readonly block: (reason: NodeBlockReason, fork?: UnsupportedForkInfo) => void;
  /** R17: the first scheduled fork a pinned client cannot run, or null. */
  readonly checkForks: () => Promise<UnsupportedForkInfo | null>;
  /** A quit, restart or newer start began (stopCheckForRun); spawn nothing more. */
  readonly isStopping: () => boolean;
  /** R13: only an empty Nimbus database needs a checkpoint. */
  readonly isNimbusDbEmpty: () => Promise<boolean>;
  /** The finalized checkpoint of the selector's beacon pair (B1). */
  readonly readAgreedCheckpoint: () => Promise<CheckpointResult>;
  /** R14: the loopback proxy to the gateway that gave the checkpoint. */
  readonly openCheckpointProxy: (
    gateway: RoutedEndpoint,
  ) => Promise<CheckpointProxy>;
}

type AgreedCheckpoint = Extract<CheckpointResult, { kind: "agreed" }>;

class FullStartError extends Error {
  override name = "FullStartError";
}

/** Rejects once Nimbus exits, so a dead Nimbus never waits out the timeout. */
async function exitBeforeReady(handle: NimbusHandle): Promise<never> {
  const code = await handle.exited;
  throw new FullStartError(`Nimbus exited with ${code} before it was ready`);
}

/** R15: no slow sync from genesis; every refusal leaves full mode off. */
const REFUSAL_BY_RESULT = {
  "too-few-gateways": NodeBlockReason.OFF_CAMPUS_NO_GATEWAY,
  mismatch: NodeBlockReason.CHECKPOINT_MISMATCH,
  "no-bootstrap": NodeBlockReason.FULL_START_FAILED,
} as const;

/**
 * @returns The agreed checkpoint, null when the database is not empty, or
 *   the refusal when an empty database gets no agreed checkpoint.
 */
async function checkpointFor(
  deps: Pick<FullStartupDeps, "isNimbusDbEmpty" | "readAgreedCheckpoint">,
): Promise<AgreedCheckpoint | NodeBlockReason | null> {
  if (!(await deps.isNimbusDbEmpty())) return null;
  const result = await deps.readAgreedCheckpoint();
  return result.kind === "agreed" ? result : REFUSAL_BY_RESULT[result.kind];
}

/** What full mode needs to start, or why it may not. */
export type StartCheck =
  | { readonly kind: "refused"; readonly refusal: FullModeRefusal }
  | { readonly kind: "ready"; readonly agreed: AgreedCheckpoint | null };

export type StartCheckDeps = Pick<
  FullStartupDeps,
  "preflight" | "checkForks" | "isNimbusDbEmpty" | "readAgreedCheckpoint"
>;

const refused = (
  reason: NodeBlockReason,
  fork?: UnsupportedForkInfo,
): StartCheck => ({
  kind: "refused",
  refusal: fork === undefined ? { reason } : { reason, fork },
});

/**
 * The refusals before anything downloads or spawns, in order: chain config
 * and bootnodes (A2), the fork schedule (B5), the checkpoint of an empty
 * database (B3). The start, the switch and Settings all use it.
 * @param deps - The checks.
 * @returns The refusal, or the checkpoint Nimbus starts from.
 */
export async function checkFullStart(
  deps: StartCheckDeps,
): Promise<StartCheck> {
  const reason = await deps.preflight();
  if (reason !== null) return refused(reason);
  const fork = await deps.checkForks();
  if (fork !== null) return refused(NodeBlockReason.FORK_UNSUPPORTED, fork);
  const checkpoint = await checkpointFor(deps);
  if (typeof checkpoint === "string") return refused(checkpoint);
  return { kind: "ready", agreed: checkpoint };
}

/** Starts Nimbus and waits for it; a Nimbus that is not ready is stopped. */
async function startReadyNimbus(
  deps: FullStartupDeps,
  checkpoint: NimbusCheckpoint | null,
): Promise<NimbusHandle> {
  const handle = await deps.startNimbus(checkpoint).catch((err: unknown) => {
    console.error("[full:start] Nimbus spawn threw:", err);
    return null;
  });
  if (handle === null) throw new FullStartError("Nimbus not started");
  try {
    await Promise.race([deps.waitNimbusReady(), exitBeforeReady(handle)]);
    return handle;
  } catch (err) {
    await handle.stop();
    throw err;
  }
}

/** R14: the proxy lives from just before the spawn until Nimbus is ready. */
async function launchNimbus(
  deps: FullStartupDeps,
  agreed: AgreedCheckpoint | null,
): Promise<NimbusHandle> {
  if (agreed === null) return startReadyNimbus(deps, null);
  const proxy = await deps.openCheckpointProxy(agreed.gateway);
  try {
    return await startReadyNimbus(deps, {
      url: proxy.url,
      blockRoot: agreed.blockRoot,
    });
  } finally {
    await proxy.close();
  }
}

/**
 * The full-mode launch steps in the doc 2.3 order: orphans, prepare, geth,
 * geth ready, guard, Nimbus, Nimbus ready. A refused preflight or a failed
 * step blocks with a reason; what started is stopped in reverse order (R11).
 * runNodeStartup opens the gate in every case.
 * @param deps - See FullStartupDeps.
 * @returns The steps for runNodeStartup.
 */
export function fullStartupSteps(deps: FullStartupDeps): NodeStartupSteps {
  let isHalted = false;
  let orphanError: unknown = null;
  let agreed: AgreedCheckpoint | null = null;

  const fail = (stage: string, err: unknown): void => {
    isHalted = true;
    // A stop the user asked for (quit, going light) is no failure to report.
    if (deps.isStopping()) {
      console.warn(`[full:start] ${stage} ended by a stop:`, err);
      return;
    }
    console.error(`[full:start] ${stage} failed; full mode not started:`, err);
    deps.block(NodeBlockReason.FULL_START_FAILED);
  };

  const refuse = (refusal: FullModeRefusal): void => {
    isHalted = true;
    deps.block(refusal.reason, refusal.fork);
  };

  return {
    stopOrphan: async () => {
      try {
        await deps.stopOrphans();
      } catch (err) {
        // R7: fail closed, never two Nimbus instances on one key.
        orphanError = err;
      }
    },
    prepareIpc: async () => {
      if (orphanError !== null) {
        await deps.holdKeysForOrphan().catch((err: unknown) => {
          // The start is refused anyway; the next one runs the guard again.
          console.error("[full:start] Keys not held after the orphan:", err);
        });
        return fail("Orphan stop", orphanError);
      }
      try {
        const check = await checkFullStart(deps);
        if (check.kind === "refused") return refuse(check.refusal);
        agreed = check.agreed;
        await deps.prepare();
      } catch (err) {
        fail("Prepare", err);
      }
    },
    spawn: async () => {
      if (isHalted || deps.isStopping()) return;
      try {
        await deps.spawnGeth();
        if (!(await deps.waitGethReady())) {
          throw new FullStartError("geth did not report ready");
        }
        // The stop may have run before this geth spawned: stop it here.
        if (deps.isStopping()) throw new FullStartError("stopped");
        await deps.guardKeys();
      } catch (err) {
        await deps.stopGeth();
        fail("geth start", err);
      }
    },
    spawnNimbus: async () => {
      if (isHalted || deps.isStopping()) return;
      let handle: NimbusHandle;
      try {
        handle = await launchNimbus(deps, agreed);
      } catch (err) {
        await deps.stopGeth();
        return fail("Nimbus start", err);
      }
      deps.onNimbusStarted(handle);
    },
  };
}
