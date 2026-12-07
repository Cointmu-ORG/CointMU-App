/**
 * Network profiles (docs/node-architecture-2.0.md, 1.1): one constant per
 * network, compiled into the app. Internal gateway addresses and pins are not
 * in this public repository: the build bakes them in (gatewayEndpoints.ts).
 */

export const NetworkId = {
  MAINNET: "mainnet",
  DEVNET: "devnet",
} as const;

export type NetworkId = (typeof NetworkId)[keyof typeof NetworkId];

/** N4: internal endpoints need SPKI pins; public ones use a public CA. */
export const EndpointKind = {
  INTERNAL: "internal",
  PUBLIC: "public",
} as const;

export type EndpointKind = (typeof EndpointKind)[keyof typeof EndpointKind];

/** One CointMU gateway server: its JSON-RPC and beacon API origins. */
export interface GatewayEndpoint {
  readonly id: string;
  readonly kind: EndpointKind;
  /** Bare https origin of the execution JSON-RPC. */
  readonly rpcUrl: string;
  /** Bare https origin of the beacon REST API. */
  readonly beaconUrl: string;
  /** Base64 SHA-256 SPKI pins; at least one for an internal endpoint. */
  readonly pins: readonly string[];
}

/** A chain parameter file from CointMU-Node, pinned by its sha256 (N12). */
export interface ChainConfigFile {
  readonly name: string;
  /** Lowercase hex SHA-256 of the file. */
  readonly sha256: string;
}

export interface DepositContract {
  readonly address: string;
  readonly block: number;
}

/** Values read from the pinned chain config (N12). */
export interface ChainParams {
  readonly genesisValidatorsRoot: string;
  readonly beaconGenesisTime: number;
  readonly slotDurationMs: number;
  readonly depositContract: DepositContract;
}

export interface NetworkProfile {
  readonly id: NetworkId;
  /** EIP-155 chain ID; signing always uses this, never a server's. */
  readonly chainId: number;
  readonly endpoints: readonly GatewayEndpoint[];
  readonly chainConfig: readonly ChainConfigFile[];
  /** null while the chain config files are placeholders. */
  readonly chainParams: ChainParams | null;
  /** null until the staking pool registry is deployed. */
  readonly stakingPoolRegistry: string | null;
  /** Appended to the userData folder, so chains never share data. */
  readonly userDataSuffix: string;
}

/** A profile before the build's gateway list is added. */
export type ProfileBase = Omit<NetworkProfile, "endpoints">;

// shortcut: placeholder files (chain-config/<id>/) and null chainParams until
// CointMU-Node ships the chain config; replace files, pins and params together.
export const MAINNET: ProfileBase = {
  id: NetworkId.MAINNET,
  chainId: 1912,
  chainConfig: [
    {
      name: "config.yaml",
      sha256:
        "0beb123f0c790e86b6fdd7a318286f9c80bed5046a34acd1e13ef2e7cc277def",
    },
    {
      name: "genesis.ssz",
      sha256:
        "a5270721c04d3772dd39d9454172d8aa7238665f8415349a5c8b707862a2f459",
    },
    {
      name: "boot_enr.yaml",
      sha256:
        "98d0228912e79a089e854c4119f44013fc850db080f1d21b122ce642ae186c16",
    },
    {
      name: "genesis.json",
      sha256:
        "492077481b6a2c716b71a7b471f9b2c8d468b6741e35a1938b5871d535453b35",
    },
    {
      name: "bootnodes.txt",
      sha256:
        "7b9c2b2f023e9f01d16e3c8d2905dbd507e052ce68d65558cf66abda3ca2f1b5",
    },
  ],
  chainParams: null,
  stakingPoolRegistry: null,
  userDataSuffix: "",
};

/** Devnet 19129: unpackaged dev runs and internal QA builds only (N3). */
export const DEVNET: ProfileBase = {
  id: NetworkId.DEVNET,
  chainId: 19129,
  chainConfig: [
    {
      name: "config.yaml",
      sha256:
        "69766be73ef774721c4cf99b42ee8b1c66c6af8f7da937756022033cc1d2f68c",
    },
    {
      name: "genesis.ssz",
      sha256:
        "0dd8662062b596be170cabcdf4fe08666d76e7eae9ce81d900cea03747c69658",
    },
    {
      name: "boot_enr.yaml",
      sha256:
        "ebfefe2262207836a5c2472f86e08c17489a36954b3fb2156b88355d5859387b",
    },
    {
      name: "genesis.json",
      sha256:
        "2f89e77cec36d4da1e72da93cb16d1d3bfb04fa00579e5a3186b46ff88775665",
    },
    {
      name: "bootnodes.txt",
      sha256:
        "8117d06e04d5bc3a1ed873bd5ff5eac9ef64a5b4e287f417272a3ed48141d51b",
    },
  ],
  chainParams: null,
  stakingPoolRegistry: null,
  userDataSuffix: "-devnet",
};
