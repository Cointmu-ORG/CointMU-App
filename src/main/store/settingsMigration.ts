import {
  DisplayCurrency,
  LayoutDensity,
  LogLevel,
  SyncMode,
  ThemeMode,
  toSettingCode,
} from "../../bridge/setting-values";
import { SETTING_RULES } from "./settingRules";

type StoreData = Record<string, unknown>;

interface CodedSetting {
  readonly section: string;
  readonly key: string;
  readonly codes: readonly string[];
  readonly fallback: string;
  readonly legacyLabels?: Readonly<Record<string, string>>;
}

/** Settings whose stored value was the English label up to 1.6.18. */
const CODED_SETTINGS: readonly CodedSetting[] = [
  {
    section: "general",
    key: "currency",
    codes: Object.values(DisplayCurrency),
    fallback: DisplayCurrency.CMU,
    legacyLabels: {
      "CMU (native)": DisplayCurrency.CMU,
      "USD ($)": DisplayCurrency.USD,
      "EUR (€)": DisplayCurrency.EUR,
      // 1.6.18 shipped the euro sign stripped from the option label.
      "EUR ()": DisplayCurrency.EUR,
    },
  },
  {
    section: "network",
    key: "syncMode",
    codes: Object.values(SyncMode),
    fallback: SyncMode.SNAP,
    legacyLabels: { "Snap (recommended)": SyncMode.SNAP },
  },
  {
    section: "advanced",
    key: "logLevel",
    codes: Object.values(LogLevel),
    fallback: LogLevel.INFO,
  },
  {
    section: "appearance",
    key: "theme",
    codes: Object.values(ThemeMode),
    fallback: ThemeMode.LIGHT,
  },
  {
    section: "appearance",
    key: "density",
    codes: Object.values(LayoutDensity),
    fallback: LayoutDensity.COMFORTABLE,
  },
];

// Up to 1.7.2 the app could switch networks: the chosen label, the custom
// networks and the chain id override that moved geth to another chain. It now
// runs CointMU Mainnet only, so these keys are dropped, along with the RPC
// endpoint field that nothing ever read.
const REMOVED_NETWORK_KEYS = [
  "network",
  "customNetworks",
  "chainId",
  "rpcEndpoint",
] as const;

/** Keys that nothing reads any more, by section. */
const RETIRED_KEYS: readonly (readonly [section: string, key: string])[] = [
  // The UI language lives in the renderer's localStorage.
  ["general", "language"],
  // Stored as true for everyone while no control existed. The renderer's
  // appearance.sidebarIconColors (off by default) replaces it.
  ["appearance", "showSidebarColors"],
  // 2.0 is PoS only: the 1.x mining section goes (moveMiningSection).
  ["notifications", "mining"],
  // The PoW to PoS schedule override from the announcement feed (#176); 2.0
  // ships after the switch and has no countdown.
  ["announcements", "posSwitch"],
];

/** Notification history entries of this type become INFO_NOTIFICATION_TYPE. */
const RETIRED_NOTIFICATION_TYPE = "mining";
const INFO_NOTIFICATION_TYPE = "info";
const NOTIFICATION_HISTORY_KEY = "notificationHistory";

/**
 * @param value - A store value.
 * @returns The value as a plain object section, or null.
 */
function asSection(value: unknown): StoreData | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as StoreData)
    : null;
}

/**
 * Converts the stored settings from earlier versions: labels (1.6.18 and
 * earlier) become codes, the network choice (1.7.2 and earlier) is removed,
 * the retired keys (RETIRED_KEYS) are removed, and the mining notifications
 * in the history become info. Wallet data is never read or written. Missing
 * sections and keys are left missing; the store defaults cover them.
 * Idempotent: running it on its own output changes nothing.
 * @param data - The whole store content.
 * @returns A migrated copy, or null when nothing needed to change.
 */
export function migrateSettingValues<T extends StoreData>(data: T): T | null {
  const migrated: StoreData = structuredClone(data);
  let hasChanged = false;

  for (const setting of CODED_SETTINGS) {
    const section = asSection(migrated[setting.section]);
    if (!section || !(setting.key in section)) continue;
    const code = toSettingCode(
      section[setting.key],
      setting.codes,
      setting.fallback,
      setting.legacyLabels,
    );
    if (section[setting.key] !== code) {
      section[setting.key] = code;
      hasChanged = true;
    }
  }

  const network = asSection(migrated.network);
  for (const key of REMOVED_NETWORK_KEYS) {
    if (network && key in network) {
      delete network[key];
      hasChanged = true;
    }
  }

  for (const [sectionName, key] of RETIRED_KEYS) {
    const section = asSection(migrated[sectionName]);
    if (section && key in section) {
      delete section[key];
      hasChanged = true;
    }
  }

  if (moveMiningSection(migrated)) hasChanged = true;
  if (refileMiningNotifications(migrated)) hasChanged = true;

  return hasChanged ? (migrated as T) : null;
}

/**
 * Deletes the 1.x mining section, copying its lowPriority (the node's OS
 * priority, design 1.5 row A18) to node.lowPriority first unless that is
 * already set.
 * @param data - The store copy being migrated; changed in place.
 * @returns True when the mining section existed.
 */
function moveMiningSection(data: StoreData): boolean {
  if (!("mining" in data)) return false;
  const lowPriority = asSection(data.mining)?.lowPriority;
  const node = asSection(data.node) ?? {};
  if (typeof lowPriority === "boolean" && !("lowPriority" in node)) {
    data.node = { ...node, lowPriority };
  }
  delete data.mining;
  return true;
}

/**
 * Files the mining notifications of 1.x (block found, mining paused) under
 * info, so the history keeps them while 2.0 has no mining type.
 * @param data - The store copy being migrated; changed in place.
 * @returns True when an entry changed.
 */
function refileMiningNotifications(data: StoreData): boolean {
  const history = data[NOTIFICATION_HISTORY_KEY];
  if (!Array.isArray(history)) return false;
  let hasChanged = false;
  for (const item of history) {
    const entry = asSection(item);
    if (entry?.type === RETIRED_NOTIFICATION_TYPE) {
      entry.type = INFO_NOTIFICATION_TYPE;
      hasChanged = true;
    }
  }
  return hasChanged;
}

// Up to the settings batch, auto-lock was a switch with a fixed 5 minutes.
const LEGACY_AUTO_LOCK_MINUTES = 5;

/**
 * Converts the old auto-lock switch to minutes, keeping what users had: on
 * stays 5 minutes (new installs get 15), off becomes Never (0). Runs before
 * applySettingRules, which would otherwise fill in the new default.
 * Idempotent.
 * @param data - The whole store content.
 * @returns A converted copy, or null when nothing needed to change.
 */
export function migrateAutoLock<T extends StoreData>(data: T): T | null {
  const security = asSection(data.security);
  if (!security || !("autoLock" in security)) return null;
  const migrated: StoreData = structuredClone(data);
  const section = migrated.security as StoreData;
  if (!("autoLockMinutes" in section)) {
    section.autoLockMinutes =
      section.autoLock === false ? 0 : LEGACY_AUTO_LOCK_MINUTES;
  }
  delete section.autoLock;
  return migrated as T;
}

/**
 * Sets every ruled setting (SETTING_RULES) that is missing or holds a value
 * its rule rejects, such as a hand-edited config.json, to its default.
 * Idempotent; runs after migrateSettingValues.
 * @param data - The whole store content.
 * @returns A filled copy, or null when nothing needed to change.
 */
export function applySettingRules<T extends StoreData>(data: T): T | null {
  const filled: StoreData = structuredClone(data);
  let hasChanged = false;
  for (const [dottedKey, rule] of Object.entries(SETTING_RULES)) {
    const parts = dottedKey.split(".");
    const leafKey = parts.pop() ?? dottedKey;
    let node = filled;
    for (const part of parts) {
      if (!asSection(node[part])) node[part] = {};
      node = node[part] as StoreData;
    }
    if (leafKey in node && rule.isValid(node[leafKey])) continue;
    node[leafKey] = structuredClone(rule.fallback);
    hasChanged = true;
  }
  return hasChanged ? (filled as T) : null;
}
