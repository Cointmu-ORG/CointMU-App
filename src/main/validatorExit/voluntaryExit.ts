/**
 * The consensus-layer voluntary exit (docs/node-architecture-2.0.md 3.5), in
 * the JSON shape of `POST /eth/v1/beacon/pool/voluntary_exits`.
 */
import { SecretKey } from "@chainsafe/blst";
import { ssz } from "@lodestar/types";
import type { ChainParams } from "../network/networkProfiles";
import {
  computeDomain,
  computeSigningRoot,
  DOMAIN_VOLUNTARY_EXIT,
} from "../validatorKeys/signingDomain";

export interface SignedVoluntaryExit {
  readonly message: {
    readonly epoch: string;
    readonly validator_index: string;
  };
  readonly signature: string;
}

export interface VoluntaryExitInput {
  readonly secret: Uint8Array;
  /** The exit is valid from this epoch on. */
  readonly epoch: number;
  readonly validatorIndex: number;
}

const bytesOf = (hex: string): Uint8Array => Buffer.from(hex.slice(2), "hex");

/**
 * Signs an exit. From Deneb on its domain is always Capella's (EIP-7044), so
 * a signed exit stays valid after later forks.
 * @param params - The profile's pinned chain parameters.
 * @param input - The key, the epoch and the validator's index.
 * @returns The signed exit; it is not sent.
 */
export function signVoluntaryExit(
  params: Pick<ChainParams, "capellaForkVersion" | "genesisValidatorsRoot">,
  { secret, epoch, validatorIndex }: VoluntaryExitInput,
): SignedVoluntaryExit {
  const domain = computeDomain(
    DOMAIN_VOLUNTARY_EXIT,
    bytesOf(params.capellaForkVersion),
    bytesOf(params.genesisValidatorsRoot),
  );
  const root = computeSigningRoot(
    ssz.phase0.VoluntaryExit,
    { epoch, validatorIndex },
    domain,
  );
  const signature = SecretKey.fromBytes(secret).sign(root).toBytes();
  return {
    message: { epoch: String(epoch), validator_index: String(validatorIndex) },
    signature: `0x${Buffer.from(signature).toString("hex")}`,
  };
}
