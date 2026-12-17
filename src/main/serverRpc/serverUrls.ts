const URL_SEPARATOR = ",";
const ALLOWED_PROTOCOLS: readonly string[] = ["http:", "https:"];

export class ServerUrlsError extends Error {
  override readonly name = "ServerUrlsError";
}

function isHttpUrl(entry: string): boolean {
  try {
    return ALLOWED_PROTOCOLS.includes(new URL(entry).protocol);
  } catch {
    return false;
  }
}

/**
 * Reads the build-time list of server RPC endpoints, in the order to try them.
 * @param raw - Comma-separated http(s) URLs; unset or empty gives no servers.
 * @returns The trimmed URLs.
 * @throws ServerUrlsError naming the first entry that is not an http(s) URL.
 */
export function parseServerUrls(raw: string | undefined): readonly string[] {
  const entries = (raw ?? "")
    .split(URL_SEPARATOR)
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  const invalid = entries.find((entry) => !isHttpUrl(entry));
  if (invalid !== undefined) {
    throw new ServerUrlsError(`server RPC URL is not http(s): ${invalid}`);
  }
  return entries;
}
