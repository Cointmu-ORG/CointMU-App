import { IpcErrorCode } from "@bridge/types";

const HEX_RADIX = 16;
const HEX_QUANTITY_RE = /^0x[0-9a-f]+$/i;

/** The server's chain differs from the profile's: nothing is signed (#188). */
export class ChainMismatchError extends Error {
  constructor(
    readonly expected: number | null,
    readonly reported: number | null,
  ) {
    super(IpcErrorCode.CHAIN_MISMATCH);
    this.name = "ChainMismatchError";
  }
}

/**
 * Picks the chain ID to sign with: always the active profile's, from main
 * (design 1.1). The server's eth_chainId is only compared, never used, so a
 * lying server cannot make the user sign for another chain.
 * @param profileChainId - window.systemInfo.chainId.
 * @param reportedHex - The server's eth_chainId answer.
 * @returns The profile chain ID.
 * @throws {ChainMismatchError} When either is missing or they differ.
 */
export function resolveSigningChainId(
  profileChainId: number | undefined,
  reportedHex: unknown,
): number {
  const reported =
    typeof reportedHex === "string" && HEX_QUANTITY_RE.test(reportedHex)
      ? parseInt(reportedHex, HEX_RADIX)
      : null;
  if (profileChainId === undefined || reported !== profileChainId) {
    throw new ChainMismatchError(profileChainId ?? null, reported);
  }
  return profileChainId;
}
