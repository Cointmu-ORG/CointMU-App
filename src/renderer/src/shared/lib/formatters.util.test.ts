import { describe, expect, it } from "vitest";
import { formatHashrate } from "./formatters.util";

describe("formatHashrate", () => {
  it("shows a dash when there is no hashrate, as on the PoS chain", () => {
    expect(formatHashrate(null)).toBe("—");
  });

  it("keeps 0 H/s for a measured zero", () => {
    expect(formatHashrate(0)).toBe("0 H/s");
  });
});
