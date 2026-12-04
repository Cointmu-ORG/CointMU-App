import { ipcMain } from "electron";
import {
  MiningAutoStartPhase,
  MiningPowerStatus,
  type MiningAutoStartState,
} from "../../bridge/types";

const MINING_OFF_MESSAGE = "Mining is off in devnet mode";

const IDLE_STATS = {
  isMining: false,
  hashrate: 0,
  difficulty: 0,
  blockNumber: 0,
} as const;

const AUTO_START_DONE: MiningAutoStartState = {
  phase: MiningAutoStartPhase.DONE,
  startsAt: null,
};

const rejectMiningChange = (): never => {
  throw new Error(MINING_OFF_MESSAGE);
};

/** The mining channels and what each answers while no miner runs. */
export const MINING_OFF_HANDLERS: Readonly<Record<string, () => unknown>> = {
  "mining:getStats": () => IDLE_STATS,
  "mining:getPowerStatus": () => MiningPowerStatus.STOPPED,
  "mining:getAutoStart": () => AUTO_START_DONE,
  "mining:cancelAutoStart": () => undefined,
  "mining:toggle": rejectMiningChange,
  "mining:setThreads": rejectMiningChange,
  "mining:setPoolAddress": rejectMiningChange,
};

/**
 * Devnet mode runs no mining controller. These handlers stand in for it so
 * the renderer's mining polls read "off" instead of failing on a missing
 * handler; switching mining on rejects.
 */
export function registerMiningOffHandlers(): void {
  for (const [channel, answer] of Object.entries(MINING_OFF_HANDLERS)) {
    ipcMain.handle(channel, answer);
  }
}
