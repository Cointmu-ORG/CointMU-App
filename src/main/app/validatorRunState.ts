/**
 * The validator's run state with this install's node (phase 14 L10, L11):
 * polled every slot-ish 12 s, pushed to every window and the tray.
 */
import { BrowserWindow } from "electron";
import { VALIDATOR_RUN_CHANNELS } from "../../bridge/ipc-channels";
import { ValidatorKeyState } from "../../bridge/validator-keys";
import { SYNCING_PATH } from "../beacon/beaconChain";
import { getNimbusPorts } from "../geth/process/ports";
import { registerValidatorRunStateHandlers } from "../ipc/validatorRunStateIpc";
import { getActiveProfile } from "../network/activeNetwork";
import { getBeaconData } from "../network/gatewayHttp";
import { PROBE_TIMEOUT_MS } from "../network/gatewayProbe";
import {
  LOCAL_ENDPOINT_ID,
  parseNodeSyncing,
} from "../network/localNodeSource";
import {
  appKeymanagerClient,
  isFullNimbusRunning,
} from "../node/appKeymanager";
import type { AppStore } from "../store/appStore";
import { currentEpoch, epochLengthMs } from "../validatorKeys/importKey";
import { readRecordOrNone } from "../validatorKeys/keyGuard";
import { readKeyState } from "../validatorKeys/keyRecord";
import {
  createRunStateWatch,
  type RunStateReads,
} from "../validatorKeys/runStateWatch";
import { setTrayValidatorState } from "./tray";
import { startValidatorPower } from "./validatorPower";

const RUN_STATE_POLL_MS = 12_000;
const MS_PER_SECOND = 1000;
const LOCALHOST_ADDR = "127.0.0.1";

function sendToWindows(channel: string, ...args: readonly unknown[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, ...args);
  }
}

async function isNimbusSynced(): Promise<boolean> {
  const local = {
    id: LOCAL_ENDPOINT_ID,
    rpcUrl: "",
    beaconUrl: `http://${LOCALHOST_ADDR}:${getNimbusPorts().rest}`,
    fetch,
  };
  const data = await getBeaconData(local, SYNCING_PATH, PROBE_TIMEOUT_MS);
  return !parseNodeSyncing(data).isSyncing;
}

function appReads(store: AppStore): RunStateReads {
  const params = getActiveProfile().chainParams;
  const keymanager = appKeymanagerClient();
  const genesisMs = (params?.beaconGenesisTime ?? 0) * MS_PER_SECOND;
  const epochMs = params === null ? 1 : epochLengthMs(params);
  return {
    // No key can exist on a network without chain parameters.
    key: () => {
      const record = params === null ? null : readRecordOrNone(store);
      return record === null
        ? null
        : { pubkey: record.pubkey, state: readKeyState(store, record.pubkey) };
    },
    isFullRunning: isFullNimbusRunning,
    isListed: async (pubkey) =>
      (await keymanager.listKeystores()).includes(pubkey),
    isSynced: isNimbusSynced,
    now: Date.now,
    epochOf: (ms) => (params === null ? 0 : currentEpoch(params, ms)),
    epochStartMs: (epoch) => genesisMs + epoch * epochMs,
  };
}

/**
 * Whether a quit stops the validator, read now instead of at the last poll.
 * @returns True exactly when isValidatorRunning holds for a fresh run state.
 */
export function isValidatorRunningNow(store: AppStore): boolean {
  const reads = appReads(store);
  return (
    reads.key()?.state === ValidatorKeyState.ACTIVE_HERE &&
    reads.isFullRunning()
  );
}

/**
 * Starts the poll and registers its IPC handlers. Each new state goes to the
 * tray, the power blocker and every window.
 * @returns Stops the poll.
 */
export function startValidatorRunState(store: AppStore): () => void {
  const power = startValidatorPower(() =>
    sendToWindows(VALIDATOR_RUN_CHANNELS.SLEEP_REPORT),
  );
  const watch = createRunStateWatch(appReads(store), (state) => {
    setTrayValidatorState(state);
    power.setState(state);
    sendToWindows(VALIDATOR_RUN_CHANNELS.RUN_STATE, state);
  });
  registerValidatorRunStateHandlers({
    store,
    watch,
    takeSleepMs: power.takeSleepMs,
  });
  const poll = (): void => {
    watch.poll().catch((err: unknown) => {
      console.error("[validator:run-state] Poll failed:", err);
    });
  };
  poll();
  const timer = setInterval(poll, RUN_STATE_POLL_MS);
  return () => clearInterval(timer);
}
