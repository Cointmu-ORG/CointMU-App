import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NODE_PINS } from "../nodeBinaries/pins";
import type { ChainParams } from "../network/networkProfiles";
import {
  findUnsupportedForks,
  firstUnsupportedFork,
  forkActivationTimeMs,
  type ForkScheduleEntry,
  parseForkSchedule,
  slotsPerEpochOf,
} from "./forkSchedule";

const DEVNET_CONFIG = readFileSync(
  join(__dirname, "../network/chain-config/devnet/config.yaml"),
  "utf8",
);
const FAR_FUTURE = "18446744073709551615";
const HEZE_VERSION = "0x90000000";
const GLOAS_VERSION = "0x80000000";

/** The devnet config with one `<NAME>_FORK_EPOCH` value replaced. */
function withEpoch(name: string, epoch: string): string {
  const pattern = new RegExp(`^${name}_FORK_EPOCH: .*$`, "m");
  expect(DEVNET_CONFIG).toMatch(pattern);
  return DEVNET_CONFIG.replace(pattern, `${name}_FORK_EPOCH: ${epoch}`);
}

function entry(currentVersion: string, epoch: string): ForkScheduleEntry {
  return { previousVersion: GLOAS_VERSION, currentVersion, epoch };
}

describe("findUnsupportedForks", () => {
  it("the pinned devnet config passes (GLOAS, HEZE and EIP8483 at FAR_FUTURE_EPOCH)", () => {
    expect(DEVNET_CONFIG).toContain(`HEZE_FORK_EPOCH: ${FAR_FUTURE}`);

    const found = findUnsupportedForks({
      configYaml: DEVNET_CONFIG,
      pins: NODE_PINS,
      gatewaySchedule: null,
    });

    expect(found).toEqual([]);
  });

  it("a scheduled GLOAS passes", () => {
    const found = findUnsupportedForks({
      configYaml: withEpoch("GLOAS", "100"),
      pins: NODE_PINS,
      gatewaySchedule: null,
    });

    expect(found).toEqual([]);
  });

  it("a scheduled HEZE refuses with its epoch", () => {
    const found = findUnsupportedForks({
      configYaml: withEpoch("HEZE", "4096"),
      pins: NODE_PINS,
      gatewaySchedule: null,
    });

    expect(found).toEqual([{ name: "HEZE", epoch: 4096 }]);
  });

  it("an unknown scheduled fork name refuses", () => {
    const found = findUnsupportedForks({
      configYaml: `${DEVNET_CONFIG}\nFOO_FORK_VERSION: 0xf0000000\nFOO_FORK_EPOCH: 7\n`,
      pins: NODE_PINS,
      gatewaySchedule: null,
    });

    expect(found).toEqual([{ name: "FOO", epoch: 7 }]);
  });

  it("a scheduled fork name with an underscore refuses", () => {
    const found = findUnsupportedForks({
      configYaml: `${DEVNET_CONFIG}\nFOO_BAR_FORK_VERSION: 0xf1000000\nFOO_BAR_FORK_EPOCH: 9\n`,
      pins: NODE_PINS,
      gatewaySchedule: [entry("0xf1000000", "9")],
    });

    expect(found).toEqual([{ name: "FOO_BAR", epoch: 9 }]);
  });

  it("an unparseable epoch refuses", () => {
    const found = findUnsupportedForks({
      configYaml: withEpoch("ALTAIR", "soon"),
      pins: NODE_PINS,
      gatewaySchedule: null,
    });

    expect(found).toEqual([{ name: "ALTAIR", epoch: null }]);
  });

  it("a gateway schedule with an unknown version refuses", () => {
    const found = findUnsupportedForks({
      configYaml: DEVNET_CONFIG,
      pins: NODE_PINS,
      gatewaySchedule: [entry("0xdeadbeef", "300")],
    });

    expect(found).toEqual([{ name: "0xdeadbeef", epoch: 300 }]);
  });

  it("a gateway schedule that schedules HEZE refuses", () => {
    const found = findUnsupportedForks({
      configYaml: DEVNET_CONFIG,
      pins: NODE_PINS,
      gatewaySchedule: [entry(HEZE_VERSION, "300")],
    });

    expect(found).toEqual([{ name: "HEZE", epoch: 300 }]);
  });

  it("a gateway schedule that lists a fork at FAR_FUTURE_EPOCH passes", () => {
    const found = findUnsupportedForks({
      configYaml: DEVNET_CONFIG,
      pins: NODE_PINS,
      gatewaySchedule: [entry("0xdeadbeef", FAR_FUTURE)],
    });

    expect(found).toEqual([]);
  });

  it("a missing gateway schedule falls back to the pinned config", () => {
    const found = findUnsupportedForks({
      configYaml: withEpoch("HEZE", "4096"),
      pins: NODE_PINS,
      gatewaySchedule: null,
    });

    expect(found.map((fork) => fork.name)).toEqual(["HEZE"]);
  });

  it("a fork missing from only one client's pins refuses", () => {
    const pins = {
      geth: NODE_PINS.geth,
      nimbus: {
        forks: NODE_PINS.nimbus.forks.filter((name) => name !== "GLOAS"),
      },
    };

    const found = findUnsupportedForks({
      configYaml: withEpoch("GLOAS", "100"),
      pins,
      gatewaySchedule: null,
    });

    expect(found).toEqual([{ name: "GLOAS", epoch: 100 }]);
  });
});

describe("firstUnsupportedFork", () => {
  const params = { beaconGenesisTime: 1_000, slotDurationMs: 6_000 };

  it("is null when every scheduled fork is run", () => {
    expect(
      firstUnsupportedFork({
        configYaml: DEVNET_CONFIG,
        pins: NODE_PINS,
        gatewaySchedule: null,
        params,
      }),
    ).toBeNull();
  });

  it("gives the fork, its epoch and its activation time", () => {
    expect(
      firstUnsupportedFork({
        configYaml: withEpoch("HEZE", "10"),
        pins: NODE_PINS,
        gatewaySchedule: null,
        params,
      }),
    ).toEqual({ name: "HEZE", epoch: 10, atMs: 1_000_000 + 10 * 32 * 6_000 });
  });

  it("gives no time for an unreadable epoch", () => {
    expect(
      firstUnsupportedFork({
        configYaml: withEpoch("ALTAIR", "soon"),
        pins: NODE_PINS,
        gatewaySchedule: null,
        params,
      }),
    ).toEqual({ name: "ALTAIR", epoch: null, atMs: null });
  });

  it("refuses an unknown preset", () => {
    expect(
      firstUnsupportedFork({
        configYaml: DEVNET_CONFIG.replace(
          "PRESET_BASE: 'mainnet'",
          "PRESET_BASE: 'gnosis'",
        ),
        pins: NODE_PINS,
        gatewaySchedule: null,
        params,
      }),
    ).toEqual({ name: "PRESET_BASE gnosis", epoch: null, atMs: null });
  });
});

describe("parseForkSchedule", () => {
  it("reads the beacon API's fork schedule", () => {
    expect(
      parseForkSchedule([
        { previous_version: "0x1", current_version: "0x2", epoch: "5" },
      ]),
    ).toEqual([{ previousVersion: "0x1", currentVersion: "0x2", epoch: "5" }]);
  });

  it("is null for anything else", () => {
    expect(parseForkSchedule({ epoch: "5" })).toBeNull();
    expect(parseForkSchedule([{ current_version: 2, epoch: "5" }])).toBeNull();
  });
});

describe("slotsPerEpochOf", () => {
  it("is 32 for the mainnet preset", () => {
    expect(slotsPerEpochOf(DEVNET_CONFIG)).toBe(32);
  });

  it("is 8 for the minimal preset", () => {
    const minimal = DEVNET_CONFIG.replace(
      "PRESET_BASE: 'mainnet'",
      "PRESET_BASE: 'minimal'",
    );

    expect(slotsPerEpochOf(minimal)).toBe(8);
  });

  it("is null for any other preset", () => {
    const other = DEVNET_CONFIG.replace(
      "PRESET_BASE: 'mainnet'",
      "PRESET_BASE: 'gnosis'",
    );

    expect(slotsPerEpochOf(other)).toBeNull();
  });
});

describe("forkActivationTimeMs", () => {
  it("the activation time uses the profile's slot duration", () => {
    const params: Pick<ChainParams, "beaconGenesisTime" | "slotDurationMs"> = {
      beaconGenesisTime: 1_000,
      slotDurationMs: 6_000,
    };

    expect(forkActivationTimeMs(params, 10, 32)).toBe(
      1_000_000 + 10 * 32 * 6_000,
    );
  });
});
