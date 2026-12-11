import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NodeMode } from "../../bridge/types";
import {
  applySettingRules,
  migrateAutoLock,
  migrateSettingValues,
} from "./settingsMigration";

// Stores written by released AppImages, run offline in an isolated profile.
// 1.6.18: EUR, the U+FFFD network label, 25 peers, Full, Turbo, Custom pool
// and Debug chosen in its UI. 1.7.1: a custom network added, then Testnet
// chosen (geth ran with --networkid 7013). Only the encrypted key payload is
// redacted. 1.10.0: built by running 1.10.0's own store migrations over the
// 1.7.1 store, then changing what 1.10.0's UI let a user change (mining on,
// its conditions, a schedule, low priority, block-found notifications in the
// history, an address name, a second account, the PoS switch override). Not
// captured from an AppImage.
const snapshot = (version = "1.6.18"): Record<string, unknown> =>
  JSON.parse(
    readFileSync(
      new URL(`./fixtures/store-${version}.fixture.json`, import.meta.url),
      "utf8",
    ),
  );

describe("migrateSettingValues", () => {
  it("converts a real 1.6.18 store to codes", () => {
    const migrated = migrateSettingValues(snapshot());

    expect(migrated).toMatchObject({
      general: { currency: "eur" },
      appearance: { theme: "light", density: "comfortable" },
      network: { syncMode: "full", maxPeers: 25 },
      advanced: { logLevel: "debug" },
    });
    expect(migrated?.general).not.toHaveProperty("language");
    expect(migrated?.network).not.toHaveProperty("network");
    expect(migrated?.network).not.toHaveProperty("chainId");
    expect(migrated?.network).not.toHaveProperty("rpcEndpoint");
  });

  it("drops the network choice of a real 1.7.1 store", () => {
    const before = snapshot("1.7.1");

    const migrated = migrateSettingValues(before);

    expect(migrated?.network).toEqual({
      listenPort: (before.network as Record<string, unknown>).listenPort,
      bootnodes: (before.network as Record<string, unknown>).bootnodes,
    });
    // Everything else is untouched, apart from the retired keys.
    expect({
      ...migrated,
      network: before.network,
      appearance: before.appearance,
      mining: before.mining,
      notifications: before.notifications,
    }).toEqual(before);
  });

  it.each(["1.6.18", "1.7.1"])(
    "drops the showSidebarColors true a %s store holds",
    (version) => {
      const before = snapshot(version);
      expect(before.appearance).toMatchObject({ showSidebarColors: true });

      const migrated = migrateSettingValues(before);

      expect(migrated?.appearance).not.toHaveProperty("showSidebarColors");
      expect(migrated?.appearance).toMatchObject({ accentColor: "#3b82f6" });
    },
  );

  it("leaves wallet data and unrelated settings untouched", () => {
    const before = snapshot();

    const migrated = migrateSettingValues(before);

    for (const key of [
      "accounts",
      "activeWalletAddress",
      "encryptedPayload",
      "geth",
      "telemetry",
      "security",
    ]) {
      expect(migrated?.[key]).toEqual(before[key]);
    }
  });

  it.each(["1.6.18", "1.7.1"])("is idempotent on a %s store", (version) => {
    const once = migrateSettingValues(snapshot(version));

    expect(once).not.toBeNull();
    expect(migrateSettingValues(once ?? {})).toBeNull();
  });

  it("does not mutate its input", () => {
    const before = snapshot();

    migrateSettingValues(before);

    expect(before).toEqual(snapshot());
  });

  it.each([
    ["CMU (native)", "cmu"],
    ["USD ($)", "usd"],
    ["EUR (€)", "eur"],
    ["EUR ()", "eur"],
    ["usd", "usd"],
    ["Yen", "cmu"],
    [42, "cmu"],
  ])("maps currency %j to %j", (stored, code) => {
    const data = { general: { currency: stored } };

    const result = migrateSettingValues(data) ?? data;

    expect(result.general).toEqual({ currency: code });
  });

  it.each([
    ["Snap (recommended)", "snap"],
    ["Light", "light"],
    ["constructor", "snap"],
  ])("maps sync mode %j to %j", (stored, code) => {
    const migrated = migrateSettingValues({ network: { syncMode: stored } });

    expect(migrated?.network).toEqual({ syncMode: code });
  });

  it.each([
    ["network", "My lab chain"],
    ["customNetworks", []],
    ["chainId", 1912],
    ["chainId", null],
    ["rpcEndpoint", "https://rpc.cointmu.net"],
  ])("removes network.%s (%j)", (key, value) => {
    expect(
      migrateSettingValues({ network: { [key]: value, maxPeers: 14 } }),
    ).toEqual({ network: { maxPeers: 14 } });
  });

  it("returns null for a store that needs nothing", () => {
    expect(migrateSettingValues({})).toBeNull();
    expect(
      migrateSettingValues({ node: { lowPriority: true }, general: {} }),
    ).toBeNull();
  });

  it("keeps an existing node.lowPriority over the 1.x mining one", () => {
    const migrated = migrateSettingValues({
      node: { lowPriority: false },
      mining: { lowPriority: true },
    });

    expect(migrated).toEqual({ node: { lowPriority: false } });
  });

  it("does not carry a mining.lowPriority that is not a boolean", () => {
    expect(migrateSettingValues({ mining: { lowPriority: "yes" } })).toEqual(
      {},
    );
  });
});

type Store = Record<string, unknown>;
type Section = Record<string, unknown>;

/**
 * Runs the migrations in the order createAppStore does.
 * @param before - A store as an earlier version left it.
 * @returns The store 2.0 runs with.
 */
function upgrade(before: Store): Store {
  const migrated = migrateSettingValues(before) ?? before;
  const autoLock = migrateAutoLock(migrated) ?? migrated;
  return applySettingRules(autoLock) ?? autoLock;
}

const WALLET_KEYS = [
  "mnemonic",
  "encryptedPayload",
  "accounts",
  "activeWalletAddress",
  "geth",
] as const;

describe("upgrade to 2.0 (PoS only)", () => {
  it.each(["1.6.18", "1.7.1", "1.10.0"])(
    "never changes the wallet, its accounts or the keystore of a %s store",
    (version) => {
      const before = snapshot(version);

      const after = upgrade(before);

      for (const key of WALLET_KEYS) {
        expect(after[key]).toEqual(before[key]);
      }
      expect(after.mnemonic).toBeDefined();
      expect(after.encryptedPayload).toBeDefined();
    },
  );

  it.each(["1.6.18", "1.7.1", "1.10.0"])(
    "moves mining.lowPriority of a %s store to node.lowPriority",
    (version) => {
      const before = snapshot(version);
      (before.mining as Section).lowPriority = true;

      const after = upgrade(before);

      expect(after.node).toEqual({ lowPriority: true, mode: NodeMode.LIGHT });
      expect(after).not.toHaveProperty("mining");
      expect(after.notifications).not.toHaveProperty("mining");
      for (const key of WALLET_KEYS) {
        expect(after[key]).toStrictEqual(before[key]);
      }
    },
  );

  it.each(["1.6.18", "1.7.1"])(
    "gives a %s store without low priority node.lowPriority false",
    (version) => {
      const after = upgrade(snapshot(version));

      expect(after.node).toEqual({ lowPriority: false, mode: NodeMode.LIGHT });
      expect(after).not.toHaveProperty("mining");
    },
  );

  it.each(["1.6.18", "1.7.1", "1.10.0"])(
    "is idempotent on a %s store",
    (version) => {
      const once = upgrade(snapshot(version));

      expect(migrateSettingValues(once)).toBeNull();
    },
  );

  it("changes nothing else in a 1.10.0 store", () => {
    const before = snapshot("1.10.0");

    const after = upgrade(before);

    expect({
      ...after,
      node: undefined,
      mining: before.mining,
      notifications: before.notifications,
      notificationHistory: before.notificationHistory,
      announcements: before.announcements,
    }).toEqual(before);
    // A 1.x store becomes an explicit light-mode store.
    expect(after.node).toEqual({ lowPriority: true, mode: NodeMode.LIGHT });
    expect(after.notifications).toEqual({
      ...(before.notifications as Section),
      mining: undefined,
    });
    expect(after.addressNames).toEqual(before.addressNames);
    expect(after.chainDataRoot).toBe(before.chainDataRoot);
  });

  it("drops the PoS switch override (#176) and keeps the dismissed ids", () => {
    const before = snapshot("1.10.0");
    expect(before.announcements).toHaveProperty("posSwitch");

    const after = upgrade(before);

    expect(after.announcements).toEqual({
      dismissed: (before.announcements as Section).dismissed,
    });
  });

  it("files the old mining notifications under info and keeps every entry", () => {
    const before = snapshot("1.10.0");
    const history = before.notificationHistory as Section[];

    const after = upgrade(before).notificationHistory as Section[];

    expect(after).toHaveLength(history.length);
    expect(after.map((item) => item.type)).toEqual([
      "info",
      "transaction",
      "info",
    ]);
    expect(after.map(({ type: _type, ...rest }) => rest)).toEqual(
      history.map(({ type: _type, ...rest }) => rest),
    );
  });

  it.each(["1.6.18", "1.7.1", "1.10.0"])(
    "is idempotent on an upgraded %s store",
    (version) => {
      const once = upgrade(snapshot(version));

      expect(migrateSettingValues(once)).toBeNull();
      expect(migrateAutoLock(once)).toBeNull();
      expect(applySettingRules(once)).toBeNull();
    },
  );
});
