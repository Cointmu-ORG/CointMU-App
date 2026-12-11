import { NodeBlockReason } from "../../bridge/types";
import type { NetworkProfile } from "../network/networkProfiles";

export interface PreflightInput {
  readonly profile: NetworkProfile;
  readonly gethEnodes: readonly string[];
  readonly nimbusEnrs: readonly string[];
}

/**
 * The refusals full mode checks before any download or spawn. A profile
 * without pinned chain params (mainnet until CointMU-Node ships its config)
 * never starts a node, and neither client starts without a way to find the
 * network (#229 for geth, the same rule for Nimbus).
 * @param input - The active profile and both bootnode lists.
 * @returns Why full mode cannot start, or null when it can.
 */
export function checkFullModePreflight(
  input: PreflightInput,
): NodeBlockReason | null {
  if (input.profile.chainParams === null) {
    return NodeBlockReason.CHAIN_CONFIG_PENDING;
  }
  if (input.gethEnodes.length === 0) return NodeBlockReason.NO_BOOTNODES;
  if (input.nimbusEnrs.length === 0) return NodeBlockReason.NO_BOOTSTRAP_ENRS;
  return null;
}
