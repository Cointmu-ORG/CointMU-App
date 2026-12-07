import type { EndpointSelector } from "./endpointSelector";

/** The first try plus one retry on the next beacon gateway. */
const MAX_ATTEMPTS = 2;
const FIRST_SERVER_ERROR_STATUS = 500;

type BeaconSelector = Pick<
  EndpointSelector,
  "beaconEndpoint" | "reportBeaconFailure"
>;

/**
 * A fetch for createBeaconClient("", …): the client passes only the path,
 * and this sends it to the selector's beacon gateway, which passed the chain
 * checks (design 1.2, step 5). A gateway that does not answer, or answers
 * 5xx, is reported and the read is tried once more on the next one; any
 * other status is the node's answer.
 * @param selector - The session's endpoint selector.
 * @returns A fetch taking a beacon API path.
 */
export function makeRoutedBeaconFetch(selector: BeaconSelector): typeof fetch {
  return async (input, init) => {
    const path = String(input);
    let lastError: unknown = null;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const endpoint = await selector.beaconEndpoint();
      if (endpoint === null) break;
      try {
        const response = await endpoint.fetch(
          `${endpoint.beaconUrl}${path}`,
          init,
        );
        if (response.status < FIRST_SERVER_ERROR_STATUS) return response;
        lastError = new Error(
          `${endpoint.id} answered HTTP ${response.status}`,
        );
      } catch (err) {
        lastError = err;
      }
      selector.reportBeaconFailure(endpoint.id);
    }
    throw lastError instanceof Error
      ? lastError
      : new Error("no CointMU beacon server passed the chain checks");
  };
}
