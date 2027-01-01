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
  /** 0x + 4 bytes; deposits are signed for it (GENESIS_FORK_VERSION). */
  readonly genesisForkVersion: string;
  /** 0x + 4 bytes; voluntary exits are signed for it (EIP-7044). */
  readonly capellaForkVersion: string;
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

// shortcut: placeholder config.yaml, genesis.ssz and genesis.json and null
// chainParams until CointMU-Node ships the chain config; replace files, pins
// and params together. Both boot files stay empty, as on the devnet: the
// build brings the boot nodes, because their addresses are not public.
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
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    },
    {
      name: "genesis.json",
      sha256:
        "492077481b6a2c716b71a7b471f9b2c8d468b6741e35a1938b5871d535453b35",
    },
    {
      name: "bootnodes.txt",
      sha256:
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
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
        "3287db5828ff0876408a2a017cb06df7236c7c62e4d216aea76d9c76a319a2a3",
    },
    {
      name: "genesis.ssz",
      sha256:
        "80db48dd88c7a5f1006900c231c658c11e416089be44aca37572900514fbd21c",
    },
    // The devnet has no public bootnodes, so both boot files are empty.
    {
      name: "boot_enr.yaml",
      sha256:
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    },
    {
      name: "genesis.json",
      sha256:
        "3fd8afc22cf982ad6eb808651681f3ec7fef6c9225b2c32c493ba581e2a8bd24",
    },
    {
      name: "bootnodes.txt",
      sha256:
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    },
  ],
  chainParams: {
    genesisValidatorsRoot:
      "0x4ccae4fedec65f000316a54df443747cd64691a24eb1ce07d6c6a41b52d5a2e8",
    genesisForkVersion: "0x10000000",
    capellaForkVersion: "0x40000000",
    beaconGenesisTime: 1797407848,
    slotDurationMs: 6000,
    depositContract: {
      address: "0x00000000219ab540356cBB839Cbe05303d7705Fa",
      block: 0,
    },
  },
  stakingPoolRegistry: null,
  userDataSuffix: "-devnet",
};
