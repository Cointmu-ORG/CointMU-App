/** Read-only GitHub REST calls for the pin check. */

const API_URL = "https://api.github.com";
const API_TIMEOUT_MS = 30_000;
const API_VERSION = "2022-11-28";

/**
 * @param {string} apiPath - e.g. `repos/ethereum/go-ethereum/releases/latest`.
 * @returns {Promise<any>} The parsed JSON response.
 * @throws {Error} Naming the path and status when the call fails.
 */
async function getJson(apiPath) {
  const headers = {
    accept: "application/vnd.github+json",
    "x-github-api-version": API_VERSION,
  };
  // Optional locally; in CI it lifts the anonymous rate limit.
  if (process.env.GITHUB_TOKEN) {
    headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const response = await fetch(`${API_URL}/${apiPath}`, {
    headers,
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`GET ${apiPath} failed: HTTP ${response.status}`);
  }
  return response.json();
}

module.exports = { getJson };
