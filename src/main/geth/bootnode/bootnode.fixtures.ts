import { SigningKey, toBeHex } from "ethers";
import { resolveBuildBootnodes, type BootnodeConfig } from "./bootnode";

const PRIVATE_KEY_BYTES = 32;
const UNCOMPRESSED_PREFIX_CHARS = 4; // "0x04"
// Key seeds double as the host's last octet; no test uses them for custom nodes.
const DEFAULT_SEEDS = [101, 106, 113];

/**
 * Three default nodes on RFC 5737 documentation addresses: what a build's
 * MAIN_VITE_BOOTNODE_ENODE list looks like, since the app ships none.
 */
export const TEST_DEFAULT_ENODES: readonly string[] = DEFAULT_SEEDS.map(
  (seed) => {
    const key = new SigningKey(toBeHex(seed, PRIVATE_KEY_BYTES));
    const nodeId = key.publicKey.slice(UNCOMPRESSED_PREFIX_CHARS);
    return `enode://${nodeId}@192.0.2.${seed}:30303`;
  },
);

/** TEST_DEFAULT_ENODES as a build's default config. */
export const TEST_DEFAULT_CONFIG: BootnodeConfig = resolveBuildBootnodes(
  TEST_DEFAULT_ENODES.join(","),
);
