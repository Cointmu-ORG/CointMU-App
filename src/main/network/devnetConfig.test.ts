import { describe, expect, it } from "vitest";
import { resolveDevnetConfig, type DevnetEnv } from "./devnetConfig";
import { NetworkConfigError } from "./networkConfigError";

const RPC = "http://192.0.2.7:8586";
const BEACON = "http://192.0.2.7:8587";
const DEVNET_ENV: DevnetEnv = {
  MAIN_VITE_DEVNET: "1",
  MAIN_VITE_DEVNET_RPC: RPC,
  MAIN_VITE_DEVNET_BEACON: BEACON,
};

describe("resolveDevnetConfig", () => {
  it("ignores every devnet variable in a packaged build", () => {
    expect(resolveDevnetConfig(true, DEVNET_ENV)).toBeNull();
  });

  it("ignores broken devnet variables in a packaged build too", () => {
    expect(
      resolveDevnetConfig(true, {
        MAIN_VITE_DEVNET: "1",
        MAIN_VITE_DEVNET_RPC: "not a url",
      }),
    ).toBeNull();
  });

  it.each([undefined, "", "0", "true", "yes"])(
    "stays off in dev when MAIN_VITE_DEVNET is %j",
    (flag) => {
      expect(
        resolveDevnetConfig(false, { ...DEVNET_ENV, MAIN_VITE_DEVNET: flag }),
      ).toBeNull();
    },
  );

  it("takes both endpoints from the environment in a dev run", () => {
    expect(resolveDevnetConfig(false, DEVNET_ENV)).toEqual({
      rpcUrl: RPC,
      beaconUrl: BEACON,
    });
  });

  it("drops a trailing slash so paths join cleanly", () => {
    const config = resolveDevnetConfig(false, {
      ...DEVNET_ENV,
      MAIN_VITE_DEVNET_BEACON: `${BEACON}/`,
    });

    expect(config?.beaconUrl).toBe(BEACON);
  });

  it.each(["MAIN_VITE_DEVNET_RPC", "MAIN_VITE_DEVNET_BEACON"] as const)(
    "has no default when %s is missing",
    (name) => {
      expect(() =>
        resolveDevnetConfig(false, { ...DEVNET_ENV, [name]: undefined }),
      ).toThrow(NetworkConfigError);
    },
  );

  it.each([
    "192.0.2.7:8586",
    "ftp://192.0.2.7:8586",
    "file:///etc/passwd",
    "http://user:pw@192.0.2.7:8586",
    "http://192.0.2.7:8586/rpc",
    "http://192.0.2.7:8586?x=1",
    "http://192.0.2.7:8586#x",
  ])("rejects the endpoint %s", (raw) => {
    expect(() =>
      resolveDevnetConfig(false, { ...DEVNET_ENV, MAIN_VITE_DEVNET_RPC: raw }),
    ).toThrow(NetworkConfigError);
  });
});
