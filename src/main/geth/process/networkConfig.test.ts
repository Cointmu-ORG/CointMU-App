import { afterEach, describe, expect, it, vi } from "vitest";
import { join } from "node:path";
import { setActiveProfile } from "../../network/activeNetwork";
import { DEVNET, MAINNET } from "../../network/networkProfiles";
import { getNetworkId, loadNetworkId, resolveDataDir } from "./networkConfig";

// vi.mock is hoisted above the imports, so its constant must be hoisted too.
const { USER_DATA_DIR } = vi.hoisted(() => ({ USER_DATA_DIR: "/user-data" }));

vi.mock("electron", () => ({ app: { getPath: () => USER_DATA_DIR } }));

afterEach(() => {
  vi.unstubAllEnvs();
  setActiveProfile({ ...MAINNET, endpoints: [] });
});

describe("loadNetworkId", () => {
  it("uses a positive GETH_NETWORK_ID", () => {
    vi.stubEnv("GETH_NETWORK_ID", "777");

    loadNetworkId();

    expect(getNetworkId()).toBe("777");
  });

  it.each(["not-a-number", "0", ""])(
    "falls back to the mainnet profile's chain id when GETH_NETWORK_ID is %j",
    (value) => {
      vi.stubEnv("GETH_NETWORK_ID", value);

      loadNetworkId();

      expect(getNetworkId()).toBe("1912");
    },
  );

  it("falls back to the active profile's chain id on devnet", () => {
    vi.stubEnv("GETH_NETWORK_ID", "");
    setActiveProfile({ ...DEVNET, endpoints: [] });

    loadNetworkId();

    expect(getNetworkId()).toBe("19129");
  });
});

describe("resolveDataDir", () => {
  it("nests the network id under the userData chaindata folder", () => {
    vi.stubEnv("GETH_NETWORK_ID", "4242");
    loadNetworkId();

    expect(resolveDataDir()).toBe(
      join(USER_DATA_DIR, "cointmu-chaindata", "4242"),
    );
  });
});
