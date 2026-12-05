import { describe, expect, it } from "vitest";
import {
  DASHBOARD_VIEW,
  STAKING_VIEW,
  isStakingAvailable,
  routableView,
} from "./workspace-nav";

const DEVNET_CHAIN_ID = 19129;

describe("isStakingAvailable", () => {
  it("hides Staking outside devnet mode", () => {
    expect(isStakingAvailable(null)).toBe(false);
  });

  it("shows Staking in devnet mode", () => {
    expect(isStakingAvailable(DEVNET_CHAIN_ID)).toBe(true);
  });
});

describe("routableView", () => {
  it("sends Staking to the dashboard outside devnet mode", () => {
    expect(routableView(STAKING_VIEW, null)).toBe(DASHBOARD_VIEW);
  });

  it("routes to Staking in devnet mode", () => {
    expect(routableView(STAKING_VIEW, DEVNET_CHAIN_ID)).toBe(STAKING_VIEW);
  });

  it("leaves other views alone", () => {
    expect(routableView("wallet", null)).toBe("wallet");
    expect(routableView("wallet", DEVNET_CHAIN_ID)).toBe("wallet");
  });
});
