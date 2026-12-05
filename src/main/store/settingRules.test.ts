import { describe, expect, it } from "vitest";
import { SETTING_RULES, findInvalidSetting } from "./settingRules";
import { applySettingRules, migrateAutoLock } from "./settingsMigration";

describe("findInvalidSetting", () => {
  it("accepts a valid leaf and rejects an invalid one", () => {
    expect(findInvalidSetting("general.closeAction", "tray")).toBeNull();
    expect(findInvalidSetting("general.closeAction", "minimize")).toBe(
      "general.closeAction",
    );
  });

  it("checks the ruled keys inside a section write", () => {
    expect(findInvalidSetting("general", { closeAction: "quit" })).toBeNull();
    expect(findInvalidSetting("general", { closeAction: 1 })).toBe(
      "general.closeAction",
    );
  });

  it("validates the whole address name map", () => {
    const address = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    expect(
      findInvalidSetting("addressNames", { [address]: "Alice" }),
    ).toBeNull();
    expect(findInvalidSetting("addressNames", { [address]: "" })).toBe(
      "addressNames",
    );
  });

  it("ignores keys a section write leaves out, and unruled keys", () => {
    expect(findInvalidSetting("general", { currency: "usd" })).toBeNull();
    expect(findInvalidSetting("network.maxPeers", "anything")).toBeNull();
  });
});

describe("applySettingRules", () => {
  it("fills a missing ruled key without touching the rest", () => {
    const before = { general: { currency: "usd" }, accounts: [] };

    const filled = applySettingRules(before);

    expect(filled?.general).toMatchObject({
      currency: "usd",
      closeAction: "quit",
    });
    expect(filled?.accounts).toEqual([]);
    expect(before.general).toEqual({ currency: "usd" });
  });

  it("resets an invalid stored value and keeps a valid one", () => {
    const reset = applySettingRules({ general: { closeAction: "explode" } });
    const valid: Record<string, unknown> = applySettingRules({}) ?? {};
    (valid.general as Record<string, unknown>).closeAction = "tray";

    expect(reset?.general).toMatchObject({ closeAction: "quit" });
    expect(applySettingRules(valid)).toBeNull();
  });

  it("keeps a stored PoS schedule override and resets a corrupt one", () => {
    const stored = {
      issuedAtMs: 1,
      schedule: { noticeStartMs: 1, switchAtMs: null },
    };
    const kept: Record<string, unknown> = applySettingRules({}) ?? {};
    (kept.announcements as Record<string, unknown>).posSwitch = stored;

    const reset = applySettingRules({
      announcements: { posSwitch: { issuedAtMs: "soon" } },
    });

    expect(applySettingRules(kept)).toBeNull();
    expect(reset?.announcements).toMatchObject({ posSwitch: null });
  });

  it("is idempotent", () => {
    const once = applySettingRules({});

    expect(once).not.toBeNull();
    expect(applySettingRules(once ?? {})).toBeNull();
  });
});

describe("mining settings in 2.0", () => {
  it("rules only mining.lowPriority, the node priority switch", () => {
    const ruled = Object.keys(SETTING_RULES).filter((key) =>
      key.startsWith("mining."),
    );

    expect(ruled).toEqual(["mining.lowPriority"]);
    expect(findInvalidSetting("mining.lowPriority", "yes")).toBe(
      "mining.lowPriority",
    );
  });
});

describe("migrateAutoLock", () => {
  it.each([
    [true, 5],
    [false, 0],
  ])("turns the old switch %j into %j minutes", (autoLock, minutes) => {
    const migrated = migrateAutoLock({
      security: { autoLock, requireBiometrics: false },
    });

    expect(migrated?.security).toEqual({
      autoLockMinutes: minutes,
      requireBiometrics: false,
    });
  });

  it("keeps a stored choice, and is idempotent", () => {
    const once = migrateAutoLock({
      security: { autoLock: true, autoLockMinutes: 30 },
    });

    expect(once?.security).toEqual({ autoLockMinutes: 30 });
    expect(migrateAutoLock(once ?? {})).toBeNull();
  });

  it("leaves new installs to the default of 15 minutes", () => {
    const store = { security: { requireBiometrics: false } };

    expect(migrateAutoLock(store)).toBeNull();
    expect(applySettingRules(store)?.security).toMatchObject({
      autoLockMinutes: 15,
    });
  });
});
