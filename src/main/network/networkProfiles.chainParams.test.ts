import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEVNET } from "./networkProfiles";

describe("devnet chain parameters", () => {
  it.each([
    ["GENESIS_FORK_VERSION", "genesisForkVersion"],
    ["CAPELLA_FORK_VERSION", "capellaForkVersion"],
  ] as const)("has the %s of the pinned config.yaml", (name, field) => {
    const config = readFileSync(
      join(__dirname, "chain-config", "devnet", "config.yaml"),
      "utf8",
    );
    const line = new RegExp(`^${name}: (0x[0-9a-f]{8})$`, "m");
    const pinned = line.exec(config)?.[1];

    expect(pinned).toBeDefined();
    expect(DEVNET.chainParams?.[field]).toBe(pinned);
  });
});
