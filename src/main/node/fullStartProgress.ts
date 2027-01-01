import type { fullNodeProgress } from "./fullNodeProgress";
import type { FullStartupDeps } from "./fullStartup";

/**
 * Notes each step of a full start for Settings (#260); the steps, their order
 * and their results stay the same. Only a real start gets it: Settings builds
 * the same deps for its checks, and must not reset a start that runs.
 * @param deps - The start steps.
 * @param progress - Where the steps are noted.
 * @returns The same steps, noted.
 */
export function withProgress(
  deps: FullStartupDeps,
  progress: Pick<typeof fullNodeProgress, "enter" | "clear">,
): FullStartupDeps {
  return {
    ...deps,
    stopOrphans: () => {
      progress.enter("preparing");
      return deps.stopOrphans();
    },
    spawnGeth: () => {
      progress.enter("starting-geth");
      return deps.spawnGeth();
    },
    startNimbus: (checkpoint) => {
      progress.enter("starting-nimbus");
      return deps.startNimbus(checkpoint);
    },
    onNimbusStarted: (handle) => {
      progress.enter("syncing");
      deps.onNimbusStarted(handle);
    },
    // The banner says why; there is nothing left to wait for.
    block: (reason, fork) => {
      progress.clear();
      deps.block(reason, fork);
    },
  };
}
