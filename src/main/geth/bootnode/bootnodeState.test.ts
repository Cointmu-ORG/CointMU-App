import { describe, expect, it } from "vitest";
import { SigningKey, toBeHex } from "ethers";
import { BootnodeSource } from "../../../bridge/types";
import { BootnodeConfigProblem, resolveBuildBootnodes } from "./bootnode";
import { TEST_DEFAULT_CONFIG, TEST_DEFAULT_ENODES } from "./bootnode.fixtures";
import {
  BOOTNODES_SETTING_KEY,
  EMPTY_BOOTNODE_SETTINGS,
} from "./bootnodeSettings";
import { buildBootnodeState, resolveBootnodeConfig } from "./bootnodeState";

/** An enode whose key is the public key of private key `seed`. */
function enodeFor(seed: number): string {
  const nodeId = new SigningKey(toBeHex(seed, 32)).publicKey.slice(4);
  return `enode://${nodeId}@198.51.100.${seed}:30303`;
}

const DEFAULTS = TEST_DEFAULT_ENODES;
const CUSTOM = enodeFor(1);
const OTHER_CUSTOM = enodeFor(2);

function storeWith(saved: unknown): { get: (key: string) => unknown } {
  return { get: (key) => (key === BOOTNODES_SETTING_KEY ? saved : undefined) };
}

describe("resolveBootnodeConfig", () => {
  it("uses the defaults unchanged when the user changed nothing", () => {
    expect(
      resolveBootnodeConfig(EMPTY_BOOTNODE_SETTINGS, TEST_DEFAULT_CONFIG),
    ).toBe(TEST_DEFAULT_CONFIG);
  });

  it("lists the enabled defaults, then the custom nodes", () => {
    const saved = {
      custom: [
        { enode: CUSTOM, label: "" },
        { enode: OTHER_CUSTOM, label: "" },
      ],
      disabled: [DEFAULTS[1]],
    };

    expect(resolveBootnodeConfig(saved, TEST_DEFAULT_CONFIG)).toEqual({
      enodes: [DEFAULTS[0], DEFAULTS[2], CUSTOM, OTHER_CUSTOM],
      source: BootnodeSource.USER,
      problem: null,
    });
  });

  it("keeps the build defaults and reports an invalid saved value", () => {
    const buildDefaults = resolveBuildBootnodes(CUSTOM);

    expect(resolveBootnodeConfig({ custom: 1 }, buildDefaults)).toEqual({
      ...buildDefaults,
      problem: BootnodeConfigProblem.INVALID_USER_VALUE,
    });
  });
});

describe("buildBootnodeState", () => {
  const SAVED = {
    custom: [{ enode: CUSTOM, label: "Lab" }],
    disabled: [DEFAULTS[2]],
  };

  it("lists every default, enabled or not, then the custom nodes", () => {
    const state = buildBootnodeState(
      storeWith(SAVED),
      TEST_DEFAULT_CONFIG,
      null,
    );

    expect(
      state.nodes.map(({ host, label, isDefault, isEnabled }) => ({
        host,
        label,
        isDefault,
        isEnabled,
      })),
    ).toEqual([
      { host: "192.0.2.101", label: "", isDefault: true, isEnabled: true },
      { host: "192.0.2.106", label: "", isDefault: true, isEnabled: true },
      { host: "192.0.2.113", label: "", isDefault: true, isEnabled: false },
      { host: "198.51.100.1", label: "Lab", isDefault: false, isEnabled: true },
    ]);
    expect(state.nodes.map((node) => node.enode)).toEqual([
      ...DEFAULTS,
      CUSTOM,
    ]);
    expect(state).toMatchObject({
      source: BootnodeSource.USER,
      isRestartPending: false,
    });
  });

  it("needs no restart when nodes were only added", () => {
    const added = { custom: [{ enode: CUSTOM, label: "" }], disabled: [] };

    expect(
      buildBootnodeState(
        storeWith(added),
        TEST_DEFAULT_CONFIG,
        TEST_DEFAULT_CONFIG,
      ).isRestartPending,
    ).toBe(false);
  });

  it("reports a restart as pending while a disabled node is still a running bootnode", () => {
    expect(
      buildBootnodeState(
        storeWith(SAVED),
        TEST_DEFAULT_CONFIG,
        TEST_DEFAULT_CONFIG,
      ).isRestartPending,
    ).toBe(true);
  });
});
