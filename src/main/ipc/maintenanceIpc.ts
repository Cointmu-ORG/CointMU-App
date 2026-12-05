import { app, ipcMain, session } from "electron";
import { MAINTENANCE_CHANNELS } from "../../bridge/ipc-channels";
import type { DagInfo } from "../../bridge/types";
import { clearAppCache } from "../app/appCache";
import { requestIndexRebuild } from "../explorerIndex/explorerIndexService";
import { assertNodeStarted } from "../geth/process/nodeStartup";
import {
  dagSizeBytes,
  deleteDagFiles,
  resolveDagDir,
} from "../mining/dagFiles";
import { resetTokenScan } from "../tokens/tokenScanService";
import { clearNftMediaCache } from "../tokens/nftMedia";

function dagDir(): string {
  return resolveDagDir(
    process.platform,
    app.getPath("home"),
    process.env.LOCALAPPDATA,
  );
}

/** Every channel here takes no arguments; anything sent along is refused. */
function assertNoArgs(channel: string, args: unknown[]): void {
  if (args.length > 0) throw new TypeError(`${channel} takes no arguments`);
}

/**
 * Registers "Clear cache" and "Remove leftover mining data (1.x)". The
 * renderer never names a path; main resolves the DAG folder.
 */
export function registerMaintenanceHandlers(): void {
  ipcMain.handle(
    MAINTENANCE_CHANNELS.CLEAR_CACHE,
    async (_, ...args: unknown[]): Promise<void> => {
      assertNoArgs(MAINTENANCE_CHANNELS.CLEAR_CACHE, args);
      await clearAppCache({
        session: session.defaultSession,
        rebuildExplorerIndex: requestIndexRebuild,
        resetTokenScan,
        clearNftMedia: clearNftMediaCache,
      });
    },
  );

  ipcMain.handle(
    MAINTENANCE_CHANNELS.GET_DAG_INFO,
    async (_, ...args: unknown[]): Promise<DagInfo> => {
      assertNoArgs(MAINTENANCE_CHANNELS.GET_DAG_INFO, args);
      return { sizeBytes: await dagSizeBytes(dagDir()) };
    },
  );

  ipcMain.handle(
    MAINTENANCE_CHANNELS.DELETE_DAG,
    async (_, ...args: unknown[]): Promise<void> => {
      assertNoArgs(MAINTENANCE_CHANNELS.DELETE_DAG, args);
      assertNodeStarted();
      await deleteDagFiles(dagDir());
    },
  );
}
