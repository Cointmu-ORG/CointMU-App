import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("read-only app shell", () => {
  const source = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");

  // After the merge a block's miner field is the fee recipient, so a validator
  // owner would get a "block mined" notification for every proposal.
  it("sends no block mined notifications", () => {
    expect(source).not.toContain("useBlockFoundNotifications");
  });
});
