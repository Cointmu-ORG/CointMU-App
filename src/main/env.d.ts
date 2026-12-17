/// <reference types="electron-vite/node" />

interface ImportMetaEnv {
  /** Error reporting DSN baked in at build time; empty disables reporting. */
  readonly MAIN_VITE_TELEMETRY_DSN?: string;
  /** Comma-separated base64 SHA-256 SPKI pins of the collector certificate. */
  readonly MAIN_VITE_TELEMETRY_PINS?: string;
  /** Bootnode enode baked in at build time; empty uses the built-in one. */
  readonly MAIN_VITE_BOOTNODE_ENODE?: string;
  /** "true" only for a notarized macOS build: enables macOS auto-update. */
  readonly MAIN_VITE_MAC_NOTARIZED?: string;
  /** https URL of the bot's GET /v1/announcements; empty turns announcements off. */
  readonly MAIN_VITE_ANNOUNCE_FEED_URL?: string;
  /** Address whose EIP-191 signature the feed must carry. */
  readonly MAIN_VITE_ANNOUNCE_SIGNER?: string;
  /** Comma-separated http(s) RPC URLs of the CointMU servers, tried in order. */
  readonly MAIN_VITE_LEGACY_RPC_URLS?: string;
}
