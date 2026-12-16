import type { UnsupportedForkInfo } from "../../bridge/types";
import type { ChainParams } from "../network/networkProfiles";
import type { NodePins } from "../nodeBinaries/pins";

/** FAR_FUTURE_EPOCH (2^64 - 1): the fork is not scheduled. */
const FAR_FUTURE_EPOCH = "18446744073709551615";
const EPOCH = /^\d+$/;
const MS_PER_SECOND = 1000;
const FORK_EPOCH_KEY = /^([A-Z0-9_]+)_FORK_EPOCH$/;
const FORK_VERSION_KEY = /^([A-Z0-9_]+)_FORK_VERSION$/;
/** `KEY: value  # comment` lines of a consensus config.yaml. */
const CONFIG_LINE = /^([A-Z0-9_]+):\s*([^#\s]+)/;
const SLOTS_PER_EPOCH_BY_PRESET: Readonly<Record<string, number>> = {
  mainnet: 32,
  minimal: 8,
};

/** One entry of a gateway's `/eth/v1/config/fork_schedule`. */
export interface ForkScheduleEntry {
  readonly previousVersion: string;
  readonly currentVersion: string;
  readonly epoch: string;
}

/** A scheduled fork the pinned clients cannot run; epoch null when unreadable. */
export interface UnsupportedFork {
  readonly name: string;
  readonly epoch: number | null;
}

export interface ForkCheckInput {
  /** The profile's pinned config.yaml. */
  readonly configYaml: string;
  readonly pins: NodePins;
  /** null when no gateway answered: the pinned config alone decides. */
  readonly gatewaySchedule: readonly ForkScheduleEntry[] | null;
}

interface ScheduledFork {
  readonly name: string;
  readonly epoch: string;
}

function parseConfig(configYaml: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of configYaml.split(/\r?\n/)) {
    const match = CONFIG_LINE.exec(line);
    if (match) values.set(match[1], match[2].replace(/^'(.*)'$/, "$1"));
  }
  return values;
}

function configForks(config: Map<string, string>): ScheduledFork[] {
  return [...config].flatMap(([key, epoch]) => {
    const name = FORK_EPOCH_KEY.exec(key)?.[1];
    return name === undefined ? [] : [{ name, epoch }];
  });
}

/** Maps each gateway version to its config name; an unknown one keeps the version. */
function gatewayForks(
  config: Map<string, string>,
  schedule: readonly ForkScheduleEntry[],
): ScheduledFork[] {
  const nameByVersion = new Map<string, string>();
  for (const [key, value] of config) {
    const name = FORK_VERSION_KEY.exec(key)?.[1];
    if (name !== undefined) nameByVersion.set(value.toLowerCase(), name);
  }
  return schedule.map(({ currentVersion, epoch }) => ({
    name: nameByVersion.get(currentVersion.toLowerCase()) ?? currentVersion,
    epoch,
  }));
}

/** GENESIS is the phase0 fork every client runs, not a pinned fork name. */
function isSupported(name: string, pins: NodePins): boolean {
  if (name === "GENESIS") return true;
  return Object.values(pins).every((pin) => pin.forks.includes(name));
}

function refusalOf(
  fork: ScheduledFork,
  pins: NodePins,
): UnsupportedFork | null {
  if (!EPOCH.test(fork.epoch)) return { name: fork.name, epoch: null };
  if (fork.epoch === FAR_FUTURE_EPOCH) return null;
  if (isSupported(fork.name, pins)) return null;
  return { name: fork.name, epoch: Number(fork.epoch) };
}

/**
 * R17: the consensus forks the profile schedules that a pinned client does
 * not run. The pinned config.yaml and, when a gateway answered, its fork
 * schedule both count. Fails closed: an unreadable epoch or a gateway
 * version the config does not name is unsupported.
 * @param input - See ForkCheckInput.
 * @returns The unsupported forks, each name once; empty when all are run.
 */
export function findUnsupportedForks(
  input: ForkCheckInput,
): readonly UnsupportedFork[] {
  const config = parseConfig(input.configYaml);
  const forks = [
    ...configForks(config),
    ...(input.gatewaySchedule === null
      ? []
      : gatewayForks(config, input.gatewaySchedule)),
  ];
  const found = new Map<string, UnsupportedFork>();
  for (const fork of forks) {
    const refusal = refusalOf(fork, input.pins);
    if (refusal !== null && !found.has(refusal.name)) {
      found.set(refusal.name, refusal);
    }
  }
  return [...found.values()];
}

export interface FirstForkInput extends ForkCheckInput {
  readonly params: Pick<ChainParams, "beaconGenesisTime" | "slotDurationMs">;
}

/**
 * The refusal full mode shows (doc 6): the first unsupported fork with its
 * activation time. A preset the app cannot time refuses as well.
 * @param input - The fork check input plus the profile's chain params.
 * @returns The fork, or null when full mode can run the schedule.
 */
export function firstUnsupportedFork(
  input: FirstForkInput,
): UnsupportedForkInfo | null {
  const slotsPerEpoch = slotsPerEpochOf(input.configYaml);
  if (slotsPerEpoch === null) {
    const preset = parseConfig(input.configYaml).get("PRESET_BASE") ?? "";
    return { name: `PRESET_BASE ${preset}`, epoch: null, atMs: null };
  }
  const fork = findUnsupportedForks(input)[0];
  if (fork === undefined) return null;
  const atMs =
    fork.epoch === null
      ? null
      : forkActivationTimeMs(input.params, fork.epoch, slotsPerEpoch);
  return { ...fork, atMs };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * @param data - The `data` of a gateway's `/eth/v1/config/fork_schedule`.
 * @returns The entries, or null when the answer has another shape.
 */
export function parseForkSchedule(
  data: unknown,
): readonly ForkScheduleEntry[] | null {
  if (!Array.isArray(data)) return null;
  const entries: ForkScheduleEntry[] = [];
  for (const item of data as unknown[]) {
    if (!isRecord(item)) return null;
    const { previous_version, current_version, epoch } = item;
    if (
      typeof previous_version !== "string" ||
      typeof current_version !== "string" ||
      typeof epoch !== "string"
    ) {
      return null;
    }
    entries.push({
      previousVersion: previous_version,
      currentVersion: current_version,
      epoch,
    });
  }
  return entries;
}

/**
 * @param configYaml - The profile's pinned config.yaml.
 * @returns SLOTS_PER_EPOCH of its PRESET_BASE, or null for a preset the app
 *   does not know (the caller refuses).
 */
export function slotsPerEpochOf(configYaml: string): number | null {
  const preset = parseConfig(configYaml).get("PRESET_BASE") ?? "";
  return SLOTS_PER_EPOCH_BY_PRESET[preset] ?? null;
}

/**
 * @param params - The profile's beacon genesis time (s) and slot duration.
 * @param epoch - The fork epoch.
 * @param slotsPerEpoch - From slotsPerEpochOf.
 * @returns When the fork activates, in Unix milliseconds.
 */
export function forkActivationTimeMs(
  params: Pick<ChainParams, "beaconGenesisTime" | "slotDurationMs">,
  epoch: number,
  slotsPerEpoch: number,
): number {
  return (
    params.beaconGenesisTime * MS_PER_SECOND +
    epoch * slotsPerEpoch * params.slotDurationMs
  );
}
