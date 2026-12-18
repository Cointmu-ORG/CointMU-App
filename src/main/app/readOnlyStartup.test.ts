import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 1.11 reads from the CointMU servers: the main entry must not start, mine
// with, restart, move, resync or clean up after the local node.
const NODE_LIFECYCLE = [
  "runNodeStartup",
  "spawnGethProcess",
  "stopOrphanedGeth",
  "attachNodeRecovery",
  "MiningController",
  "registerNodeControlHandlers",
  "registerBootnodeHandlers",
  "registerChainDataHandlers",
  "registerChainResyncHandlers",
  "registerMaintenanceHandlers",
];

describe("read-only main entry", () => {
  const source = readFileSync(new URL("./index.ts", import.meta.url), "utf8");

  it("has no part of the local node lifecycle", () => {
    expect(NODE_LIFECYCLE.filter((name) => source.includes(name))).toEqual([]);
  });

  it("answers the wallet history and explorer insights", () => {
    expect(source).toMatch(/registerActivityHandlers\(\)/);
  });

  it("reports server reachability to the window", () => {
    expect(source).toMatch(/registerServerHandlers\(win\)/);
  });
});
