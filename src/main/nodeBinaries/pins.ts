import pins from "../../../resources/node-binaries/pins.json";
import { NodeBinaryError, NodeBinaryErrorCode } from "./nodeBinaryError";

export type NodeClient = "geth" | "nimbus";
export const NODE_CLIENTS: readonly NodeClient[] = ["geth", "nimbus"];
export type PlatformKey = "linux-x64" | "win32-x64" | "darwin-arm64";

/** One pinned build of a client (doc 2.2), compiled into the app. */
export interface BinaryPin {
  readonly client: NodeClient;
  readonly version: string;
  /** Consensus fork names (`<NAME>_FORK_EPOCH` keys) this version runs (N15). */
  readonly forks: readonly string[];
  readonly url: string;
  readonly archiveSha256: string;
  readonly archiveBytes: number;
  /** The binary's path inside the archive, `/` separated. */
  readonly binaryPath: string;
  readonly binarySha256: string;
}

type PlatformPin = Omit<BinaryPin, "client" | "version" | "forks">;

interface ClientPins {
  readonly version: string;
  readonly forks: readonly string[];
  readonly platforms: Partial<Record<PlatformKey, PlatformPin>>;
}

const PINS: Record<NodeClient, ClientPins> = pins;

/** The consensus forks each pinned client runs, for the fork check (R17). */
export type NodePins = Readonly<
  Record<NodeClient, { readonly forks: readonly string[] }>
>;
export const NODE_PINS: NodePins = PINS;

const PLATFORM_KEYS: readonly PlatformKey[] = [
  "linux-x64",
  "win32-x64",
  "darwin-arm64",
];

/**
 * @returns The pins key of this OS and CPU, or null when nothing is pinned
 *   for it.
 */
export function currentPlatformKey(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): PlatformKey | null {
  return PLATFORM_KEYS.find((key) => key === `${platform}-${arch}`) ?? null;
}

/**
 * @param client - geth or nimbus.
 * @param platformKey - Defaults to this machine's.
 * @returns The pinned build for that client and platform.
 * @throws {NodeBinaryError} UNSUPPORTED_PLATFORM when none is pinned.
 */
export function getBinaryPin(
  client: NodeClient,
  platformKey: PlatformKey | null = currentPlatformKey(),
): BinaryPin {
  const { version, forks, platforms } = PINS[client];
  const pin = platformKey ? platforms[platformKey] : undefined;
  if (!pin) {
    throw new NodeBinaryError(
      NodeBinaryErrorCode.UNSUPPORTED_PLATFORM,
      `No pinned ${client} ${version} build for ${platformKey ?? `${process.platform}-${process.arch}`}`,
    );
  }
  return { client, version, forks, ...pin };
}
