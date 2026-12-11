import { describe, expect, it } from "vitest";
import { resolveActiveNetwork, type NetworkEnv } from "./activeNetwork";
import { NetworkConfigError } from "./networkConfigError";
import { EndpointKind, NetworkId } from "./networkProfiles";

const PIN = Buffer.alloc(32, 7).toString("base64");
const GATEWAY = {
  id: "gw1",
  kind: EndpointKind.INTERNAL,
  rpcUrl: "https://192.0.2.7:8545",
  beaconUrl: "https://192.0.2.7:5052",
  pins: [PIN],
};
const GATEWAYS = JSON.stringify([GATEWAY]);
const DEV_RPC = "http://192.0.2.7:8586";
const DEV_BEACON = "http://192.0.2.7:8587";
const DEV_RUN: NetworkEnv = {
  MAIN_VITE_DEVNET: "1",
  MAIN_VITE_DEVNET_RPC: DEV_RPC,
  MAIN_VITE_DEVNET_BEACON: DEV_BEACON,
};
const PACKAGED = true;
const UNPACKAGED = false;

describe("resolveActiveNetwork", () => {
  it("runs mainnet by default", () => {
    const { profile, devnetEndpoint } = resolveActiveNetwork(PACKAGED, {});

    expect(profile.id).toBe(NetworkId.MAINNET);
    expect(profile.chainId).toBe(1912);
    expect(profile.userDataSuffix).toBe("");
    expect(profile.endpoints).toEqual([]);
    expect(devnetEndpoint).toBeNull();
  });

  it("takes the mainnet gateways baked in by the build", () => {
    const { profile } = resolveActiveNetwork(PACKAGED, {
      MAIN_VITE_MAINNET_GATEWAYS: GATEWAYS,
    });

    expect(profile.endpoints).toEqual([GATEWAY]);
  });

  it("refuses broken mainnet gateways", () => {
    expect(() =>
      resolveActiveNetwork(PACKAGED, { MAIN_VITE_MAINNET_GATEWAYS: "[{" }),
    ).toThrow(NetworkConfigError);
  });

  it("ignores the devnet gateways in a mainnet session", () => {
    const { profile } = resolveActiveNetwork(PACKAGED, {
      MAIN_VITE_DEVNET_GATEWAYS: "[{",
    });

    expect(profile.id).toBe(NetworkId.MAINNET);
  });

  it("ignores the dev-run devnet variables in a packaged build", () => {
    const { profile, devnetEndpoint } = resolveActiveNetwork(PACKAGED, DEV_RUN);

    expect(profile.id).toBe(NetworkId.MAINNET);
    expect(devnetEndpoint).toBeNull();
  });

  it("runs the devnet from the env endpoints in a dev run", () => {
    const { profile, devnetEndpoint } = resolveActiveNetwork(
      UNPACKAGED,
      DEV_RUN,
    );

    expect(profile.id).toBe(NetworkId.DEVNET);
    expect(profile.chainId).toBe(19129);
    expect(profile.userDataSuffix).toBe("-devnet");
    expect(devnetEndpoint).toEqual({ rpcUrl: DEV_RPC, beaconUrl: DEV_BEACON });
  });

  it("takes the devnet gateways in a devnet session", () => {
    const { profile } = resolveActiveNetwork(UNPACKAGED, {
      ...DEV_RUN,
      MAIN_VITE_DEVNET_GATEWAYS: GATEWAYS,
      MAIN_VITE_MAINNET_GATEWAYS: "[{",
    });

    expect(profile.endpoints).toEqual([GATEWAY]);
  });

  it.each([PACKAGED, UNPACKAGED])(
    "makes a QA build (packaged %s) a devnet build on the devnet gateways",
    (isPackaged) => {
      const { profile, devnetEndpoint } = resolveActiveNetwork(isPackaged, {
        MAIN_VITE_QA_DEVNET: "1",
        MAIN_VITE_DEVNET_GATEWAYS: GATEWAYS,
      });

      expect(profile.id).toBe(NetworkId.DEVNET);
      expect(profile.endpoints).toEqual([GATEWAY]);
      expect(devnetEndpoint).toBeNull();
    },
  );

  it.each([undefined, "", "[]"])(
    "refuses a QA build whose devnet gateway list is %j",
    (gateways) => {
      expect(() =>
        resolveActiveNetwork(PACKAGED, {
          MAIN_VITE_QA_DEVNET: "1",
          MAIN_VITE_DEVNET_GATEWAYS: gateways,
        }),
      ).toThrow(
        "This QA build runs the devnet but was built without MAIN_VITE_DEVNET_GATEWAYS",
      );
    },
  );

  it("runs a dev run with the QA flag on the env endpoints", () => {
    const { profile, devnetEndpoint } = resolveActiveNetwork(UNPACKAGED, {
      ...DEV_RUN,
      MAIN_VITE_QA_DEVNET: "1",
    });

    expect(profile.id).toBe(NetworkId.DEVNET);
    expect(devnetEndpoint).not.toBeNull();
  });

  it.each(["", "0", "true", "yes"])(
    "stays on mainnet when the QA flag is %j",
    (flag) => {
      const { profile } = resolveActiveNetwork(PACKAGED, {
        MAIN_VITE_QA_DEVNET: flag,
      });

      expect(profile.id).toBe(NetworkId.MAINNET);
    },
  );
});
