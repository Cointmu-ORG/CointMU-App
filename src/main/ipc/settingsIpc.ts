import { ipcMain } from "electron";
import { broadcastWalletState } from "../extension/extensionSyncServer";
import { getRpcPort } from "../geth/process/ports";
import { isBootnodeSettingKey } from "../geth/bootnode/bootnodeSettings";
import { restartNodeByUser } from "../geth/process/nodeRestart";
import { applyLoginItem } from "../app/loginItem";
import type { AppStore } from "../store/appStore";
import { ADDRESS_NAMES_KEY } from "../../bridge/address-names";
import { CHAIN_DATA_ROOT_KEY, findInvalidSetting } from "../store/settingRules";
import { ACCOUNTS_KEY, hasInvalidAccountLabel } from "../store/accountLabels";
import { applySettingRules } from "../store/settingsMigration";
import { isValidatorSettingKey } from "../validatorKeys/keyRecord";

// Dismissals and the PoS schedule override are written only by main from the
// verified feed; a renderer write would bypass the anti-rollback check.
const ANNOUNCEMENTS_SECTION = "announcements";

// Read when geth starts (spawnGethProcess); saving a new value restarts it.
const GETH_SETTING_KEYS = [
  "network.listenPort",
  "network.maxPeers",
  "advanced.logLevel",
] as const;
const LOGIN_ITEM_SETTING_KEYS = [
  "general.launchAtLogin",
  "general.openInBackground",
] as const;

/**
 * electron-store drops a backslash from a key, so `\validator` names the
 * validator section but passes every check below. No setting name has one.
 */
function refuseEscapedKey(channel: string, key: string): void {
  if (key.includes("\\")) {
    throw new TypeError(`${channel} refuses a key with a backslash`);
  }
}

/**
 * Snapshots a few dotted keys, so a write of a whole section (as "Reset all
 * settings" and the advanced store do) is compared too.
 */
function readSettings(store: AppStore, keys: readonly string[]): string {
  return JSON.stringify(keys.map((key) => store.get(key)));
}

/**
 * Registers the settings read/write handlers. Changing the active wallet
 * re-broadcasts wallet state to the paired extension, changing a setting
 * geth starts with restarts the node, and the login item settings are written
 * to the OS. Writes that
 * would bypass a dedicated, validated channel (the bootnode list) are refused.
 * @param {AppStore} store - The electron-store instance containing user preferences.
 * @returns {void}
 */
export function registerSettingsHandlers(store: AppStore): void {
  ipcMain.handle("settings:get", (_, key: unknown) => {
    // electron-store answers a key that is no string with the whole store.
    if (typeof key !== "string") {
      throw new TypeError("settings:get expects a string key");
    }
    refuseEscapedKey("settings:get", key);
    if (isValidatorSettingKey(key)) {
      throw new Error("settings:get cannot read the validator key section");
    }
    return store.get(key);
  });
  ipcMain.handle("settings:set", (_, key: unknown, value: unknown) => {
    // electron-store also accepts an object of many keys; only one dotted key is allowed here.
    if (typeof key !== "string") {
      throw new TypeError("settings:set expects a string key");
    }
    refuseEscapedKey("settings:set", key);
    if (isBootnodeSettingKey(key)) {
      throw new Error(
        `settings:set cannot write "${key}"; use the bootnode settings channel`,
      );
    }
    if (
      key === ANNOUNCEMENTS_SECTION ||
      key.startsWith(`${ANNOUNCEMENTS_SECTION}.`)
    ) {
      throw new Error(
        `settings:set cannot write "${key}"; only the announcement feed writes it`,
      );
    }
    // A renderer write could release a key that the guard blocked.
    if (isValidatorSettingKey(key)) {
      throw new Error(
        `settings:set cannot write "${key}"; use the validator key channels`,
      );
    }
    if (key === CHAIN_DATA_ROOT_KEY) {
      throw new Error(
        `settings:set cannot write "${key}"; use the chain data move channel`,
      );
    }
    // A one-name write would skip the map check, and the startup rule pass
    // would then replace the whole invalid map, losing every name.
    if (key.startsWith(`${ADDRESS_NAMES_KEY}.`)) {
      throw new TypeError(
        `settings:set cannot write "${key}"; write the whole ${ADDRESS_NAMES_KEY} map`,
      );
    }
    // A write below the list (one account or one label) would skip the label check.
    if (key.startsWith(`${ACCOUNTS_KEY}.`)) {
      throw new TypeError(
        `settings:set cannot write "${key}"; write the whole ${ACCOUNTS_KEY} list`,
      );
    }
    if (
      key === ACCOUNTS_KEY &&
      hasInvalidAccountLabel(value, store.get(ACCOUNTS_KEY))
    ) {
      throw new TypeError(
        `settings:set rejected an account label in "${ACCOUNTS_KEY}"`,
      );
    }
    const invalidKey = findInvalidSetting(key, value);
    if (invalidKey) {
      throw new TypeError(`settings:set rejected the value of "${invalidKey}"`);
    }
    const gethSettingsBefore = readSettings(store, GETH_SETTING_KEYS);
    const loginItemBefore = readSettings(store, LOGIN_ITEM_SETTING_KEYS);
    store.set(key, value);
    // A whole-section write (Reset to defaults) drops keys it does not list.
    const filled = applySettingRules(store.store);
    if (filled) store.store = filled;
    if (readSettings(store, GETH_SETTING_KEYS) !== gethSettingsBefore) {
      restartNodeByUser(store);
    }
    if (readSettings(store, LOGIN_ITEM_SETTING_KEYS) !== loginItemBefore) {
      applyLoginItem(store);
    }
    if (key === "activeWalletAddress") {
      void broadcastWalletState(store, getRpcPort());
    }
  });
  ipcMain.handle("settings:getAll", () =>
    Object.fromEntries(
      Object.entries(store.store).filter(
        ([key]) => !isValidatorSettingKey(key),
      ),
    ),
  );
}
