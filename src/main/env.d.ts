/// <reference types="electron-vite/node" />

interface ImportMetaEnv {
  /** Error reporting DSN baked in at build time; empty disables reporting. */
  readonly MAIN_VITE_TELEMETRY_DSN?: string;
  /** Comma-separated base64 SHA-256 SPKI pins of the collector certificate. */
  readonly MAIN_VITE_TELEMETRY_PINS?: string;
  /** Bootnode enode baked in at build time; empty uses the built-in one. */
  readonly MAIN_VITE_BOOTNODE_ENODE?: string;
  /** Nimbus boot ENRs baked in at build time, comma-separated; empty: full mode refuses. */
  readonly MAIN_VITE_BOOTNODE_ENR?: string;
  /** "true" only for a notarized macOS build: enables macOS auto-update. */
  readonly MAIN_VITE_MAC_NOTARIZED?: string;
  /** https URL of the bot's GET /v1/announcements; empty turns announcements off. */
  readonly MAIN_VITE_ANNOUNCE_FEED_URL?: string;
  /** Address whose EIP-191 signature the feed must carry. */
  readonly MAIN_VITE_ANNOUNCE_SIGNER?: string;
  /** "1" only in internal QA builds: the build runs the devnet profile (N3). The release workflow never sets it. */
  readonly MAIN_VITE_QA_DEVNET?: string;
  /** JSON gateway list of the mainnet profile (network/gatewayEndpoints.ts); empty means none. */
  readonly MAIN_VITE_MAINNET_GATEWAYS?: string;
  /** JSON gateway list of the devnet profile; read only in a devnet session. */
  readonly MAIN_VITE_DEVNET_GATEWAYS?: string;
  /** "1" in an unpackaged run only: use the PoS devnet, see network/devnetConfig.ts. */
  readonly MAIN_VITE_DEVNET?: string;
  /** Devnet execution RPC origin; read only when MAIN_VITE_DEVNET is on. */
  readonly MAIN_VITE_DEVNET_RPC?: string;
  /** Devnet beacon API origin; read only when MAIN_VITE_DEVNET is on. */
  readonly MAIN_VITE_DEVNET_BEACON?: string;
}
