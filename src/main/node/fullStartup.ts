import { NodeBlockReason } from "../../bridge/types";
import type { NodeStartupSteps } from "../geth/process/nodeStartup";
import type { NimbusHandle } from "../nimbus/nimbusProcess";

/** How long Nimbus may take to answer its health endpoint (design 2.3). */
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
  readonly hasKeys: () => Promise<boolean>;
  /** The R8 guard placeholder: every key to hold/. */
  readonly holdKeys: () => Promise<void>;
  /** @returns null when the Nimbus binary failed its check. */
  readonly startNimbus: () => Promise<NimbusHandle | null>;
  /** @throws When Nimbus is not healthy within NIMBUS_READY_TIMEOUT_MS. */
  readonly waitNimbusReady: () => Promise<void>;
  /** Supervises the ready Nimbus and keeps it for the stop. */
  readonly onNimbusStarted: (handle: NimbusHandle) => void;
  readonly block: (reason: NodeBlockReason) => void;
  /** isFullStopping: a quit or restart began; spawn nothing more. */
  readonly isStopping: () => boolean;
}

class FullStartError extends Error {
  override name = "FullStartError";
}

/** Rejects once Nimbus exits, so a dead Nimbus never waits out the timeout. */
async function exitBeforeReady(handle: NimbusHandle): Promise<never> {
  const code = await handle.exited;
  throw new FullStartError(`Nimbus exited with ${code} before it was ready`);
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

  const fail = (stage: string, err: unknown): void => {
    console.error(`[full:start] ${stage} failed; full mode not started:`, err);
    isHalted = true;
    deps.block(NodeBlockReason.FULL_START_FAILED);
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
      if (orphanError !== null) return fail("Orphan stop", orphanError);
      const reason = await deps.preflight();
      if (reason !== null) {
        isHalted = true;
        deps.block(reason);
        return;
      }
      try {
        await deps.prepare();
      } catch (err) {
        fail("Prepare", err);
      }
    },
    spawn: async () => {
      if (isHalted) return;
      try {
        await deps.spawnGeth();
        if (!(await deps.waitGethReady())) {
          throw new FullStartError("geth did not report ready");
        }
        if (await deps.hasKeys()) await deps.holdKeys();
      } catch (err) {
        await deps.stopGeth();
        fail("geth start", err);
      }
    },
    spawnNimbus: async () => {
      if (isHalted || deps.isStopping()) return;
      const handle = await deps.startNimbus().catch((err: unknown) => {
        console.error("[full:start] Nimbus spawn threw:", err);
        return null;
      });
      try {
        if (handle === null) throw new FullStartError("Nimbus not started");
        await Promise.race([deps.waitNimbusReady(), exitBeforeReady(handle)]);
      } catch (err) {
        await handle?.stop();
        await deps.stopGeth();
        return fail("Nimbus start", err);
      }
      deps.onNimbusStarted(handle);
    },
  };
}
