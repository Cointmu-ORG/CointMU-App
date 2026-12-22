import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEVNET } from "./networkProfiles";

describe("devnet chain parameters", () => {
  it("has the genesis fork version of the pinned config.yaml", () => {
    const config = readFileSync(
      join(__dirname, "chain-config", "devnet", "config.yaml"),
      "utf8",
    );
    const pinned = /^GENESIS_FORK_VERSION: (0x[0-9a-f]{8})$/m.exec(config)?.[1];

    expect(pinned).toBeDefined();
    expect(DEVNET.chainParams?.genesisForkVersion).toBe(pinned);
  });
});
