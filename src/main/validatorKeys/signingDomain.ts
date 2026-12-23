/**
 * compute_domain and compute_signing_root from the consensus specs, over the
 * @lodestar/types SSZ containers. The app writes this glue itself because
 * Lodestar's versions live in @lodestar/state-transition, which needs
 * @lodestar/native (no Windows build); see docs/node-architecture-2.0.md 3.1.
 */
import { ssz } from "@lodestar/types";

/** DOMAIN_DEPOSIT from the phase 0 specs. */
export const DOMAIN_DEPOSIT = Uint8Array.of(3, 0, 0, 0);

/** DOMAIN_VOLUNTARY_EXIT from the phase 0 specs. */
export const DOMAIN_VOLUNTARY_EXIT = Uint8Array.of(4, 0, 0, 0);

/** Deposits are signed with a zero genesis validators root (specs). */
export const ZERO_ROOT = new Uint8Array(32);

const DOMAIN_TYPE_BYTES = 4;
const FORK_DATA_ROOT_BYTES = 28;

/** @returns `domain_type ‖ fork_data_root[:28]`. */
export function computeDomain(
  domainType: Uint8Array,
  forkVersion: Uint8Array,
  genesisValidatorsRoot: Uint8Array,
): Uint8Array {
  const forkDataRoot = ssz.phase0.ForkData.hashTreeRoot({
    currentVersion: forkVersion,
    genesisValidatorsRoot,
  });
  const domain = new Uint8Array(DOMAIN_TYPE_BYTES + FORK_DATA_ROOT_BYTES);
  domain.set(domainType);
  domain.set(forkDataRoot.subarray(0, FORK_DATA_ROOT_BYTES), DOMAIN_TYPE_BYTES);
  return domain;
}

/** @returns The SigningData root of `value` under `domain`. */
export function computeSigningRoot<T>(
  type: { hashTreeRoot(value: T): Uint8Array },
  value: T,
  domain: Uint8Array,
): Uint8Array {
  return ssz.phase0.SigningData.hashTreeRoot({
    objectRoot: type.hashTreeRoot(value),
    domain,
  });
}
