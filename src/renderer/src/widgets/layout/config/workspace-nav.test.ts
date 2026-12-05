import { describe, expect, it } from "vitest";
import {
  MINING_VIEW,
  STAKING_VIEW,
  routableView,
  stakeOrMineView,
} from "./workspace-nav";

const DEVNET_CHAIN_ID = 19129;

describe("stakeOrMineView", () => {
  it("keeps Mining in a normal (chain 1912, PoW) session", () => {
    expect(stakeOrMineView(null)).toBe(MINING_VIEW);
  });

  it("shows Staking only in devnet mode", () => {
    expect(stakeOrMineView(DEVNET_CHAIN_ID)).toBe(STAKING_VIEW);
  });
});

describe("routableView", () => {
  it("never routes to Staking outside devnet mode", () => {
    expect(routableView(STAKING_VIEW, null)).toBe(MINING_VIEW);
    expect(routableView(MINING_VIEW, null)).toBe(MINING_VIEW);
  });

  it("swaps Mining for Staking in devnet mode", () => {
    expect(routableView(MINING_VIEW, DEVNET_CHAIN_ID)).toBe(STAKING_VIEW);
  });

  it("leaves other views alone", () => {
    expect(routableView("wallet", null)).toBe("wallet");
    expect(routableView("wallet", DEVNET_CHAIN_ID)).toBe("wallet");
  });
});
