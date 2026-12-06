/** The build's network settings are unusable; the app shows why and exits. */
export class NetworkConfigError extends Error {
  override name = "NetworkConfigError";
}
