import { describe, expect, it } from "vitest";
import { DASHBOARD_VIEW, STAKING_VIEW, routableView } from "./workspace-nav";

describe("routableView", () => {
  it("sends Staking to the dashboard where staking is unavailable", () => {
    expect(routableView(STAKING_VIEW, false)).toBe(DASHBOARD_VIEW);
  });

  it("routes to Staking where staking is available", () => {
    expect(routableView(STAKING_VIEW, true)).toBe(STAKING_VIEW);
  });

  it("leaves other views alone", () => {
    expect(routableView("wallet", false)).toBe("wallet");
    expect(routableView("wallet", true)).toBe("wallet");
  });
});
