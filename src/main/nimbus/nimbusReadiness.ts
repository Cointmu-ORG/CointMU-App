/** Between two health requests. */
export const NIMBUS_HEALTH_POLL_MS = 1_000;
/** One health request; the REST server answers at once when it is up. */
const HEALTH_REQUEST_TIMEOUT_MS = 2_000;
const HEALTH_PATH = "/eth/v1/node/health";
// 200 synced, 206 syncing; 503 means not initialized yet (beacon API spec).
const READY_STATUSES: readonly number[] = [200, 206];

export class NimbusNotReadyError extends Error {
  override name = "NimbusNotReadyError";
}

export interface NimbusHealthOptions {
  /** Nimbus REST base URL, e.g. http://127.0.0.1:5052. */
  readonly url: string;
  readonly timeoutMs: number;
  readonly fetch: typeof fetch;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
}

async function isHealthy(opts: NimbusHealthOptions): Promise<boolean> {
  try {
    const response = await opts.fetch(`${opts.url}${HEALTH_PATH}`, {
      signal: AbortSignal.timeout(HEALTH_REQUEST_TIMEOUT_MS),
    });
    return READY_STATUSES.includes(response.status);
  } catch (err) {
    // Refused or timed out: the REST server is not up yet; asked again below.
    console.debug("[nimbus:ready] Health request failed:", err);
    return false;
  }
}

/**
 * Waits until Nimbus's health endpoint answers 200 or 206 (design 2.3 step 5).
 * @param opts - See NimbusHealthOptions.
 * @throws {NimbusNotReadyError} When it has not answered so by `timeoutMs`.
 */
export async function waitForNimbusHealth(
  opts: NimbusHealthOptions,
): Promise<void> {
  const deadline = opts.now() + opts.timeoutMs;
  while (opts.now() < deadline) {
    if (await isHealthy(opts)) return;
    await opts.sleep(NIMBUS_HEALTH_POLL_MS);
  }
  throw new NimbusNotReadyError(
    `Nimbus did not report healthy within ${opts.timeoutMs} ms`,
  );
}
