const MS_PER_SECOND = 1000;
const POSITIVE_INTEGER = /^[1-9][0-9]*$/;

/** The beacon node was unreachable, timed out, failed, or answered an unexpected shape. */
export class BeaconError extends Error {
  override name = "BeaconError";
  /** The status of a non-2xx answer, else null. */
  readonly httpStatus: number | null;

  /**
   * @param message - What failed, with the path.
   * @param httpStatus - The status of a non-2xx answer, else null.
   */
  constructor(message: string, httpStatus: number | null = null) {
    super(message);
    this.httpStatus = httpStatus;
  }
}

/**
 * Reads the slot length from the chain spec: SLOT_DURATION_MS where the node
 * has it, else SECONDS_PER_SLOT. Never a hardcoded 12 s.
 * @param spec - The `data` of /eth/v1/config/spec.
 * @returns The slot length in milliseconds.
 * @throws {BeaconError} When neither value is a positive integer.
 */
export function slotDurationFromSpec(spec: Record<string, unknown>): number {
  const { SLOT_DURATION_MS: ms, SECONDS_PER_SLOT: seconds } = spec;
  if (typeof ms === "string" && POSITIVE_INTEGER.test(ms)) return Number(ms);
  if (typeof seconds === "string" && POSITIVE_INTEGER.test(seconds)) {
    return Number(seconds) * MS_PER_SECOND;
  }
  throw new BeaconError("beacon spec has no slot length");
}
