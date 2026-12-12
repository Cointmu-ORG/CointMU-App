import { describe, expect, it } from "vitest";
import { NodeBlockReason } from "../../bridge/types";
import { DEVNET, MAINNET } from "../network/networkProfiles";
import { checkFullModePreflight } from "./fullModePreflight";

const ENODE = "enode://" + "a".repeat(128) + "@192.0.2.1:30303";
const ENR = "enr:-Iq4QJk4WqRkjsX5c2CXtOra6HnxN";

describe("checkFullModePreflight", () => {
  it("refuses CHAIN_CONFIG_PENDING when chainParams is null", () => {
    expect(
      checkFullModePreflight({
        profile: { ...MAINNET, endpoints: [] },
        gethEnodes: [ENODE],
        nimbusEnrs: [ENR],
      }),
    ).toBe(NodeBlockReason.CHAIN_CONFIG_PENDING);
  });

  it("refuses NO_BOOTNODES without geth enodes", () => {
    expect(
      checkFullModePreflight({
        profile: { ...DEVNET, endpoints: [] },
        gethEnodes: [],
        nimbusEnrs: [ENR],
      }),
    ).toBe(NodeBlockReason.NO_BOOTNODES);
  });

  it("refuses NO_BOOTSTRAP_ENRS without Nimbus ENRs", () => {
    expect(
      checkFullModePreflight({
        profile: { ...DEVNET, endpoints: [] },
        gethEnodes: [ENODE],
        nimbusEnrs: [],
      }),
    ).toBe(NodeBlockReason.NO_BOOTSTRAP_ENRS);
  });

  it("passes on DEVNET with one enode and one ENR", () => {
    expect(
      checkFullModePreflight({
        profile: { ...DEVNET, endpoints: [] },
        gethEnodes: [ENODE],
        nimbusEnrs: [ENR],
      }),
    ).toBeNull();
  });
});
