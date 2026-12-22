import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertOutsideValidatorData,
  overlapsValidatorData,
  ValidatorDataPathError,
} from "./validatorDataGuard";

const NODE_ROOT = join("/user-data", "node");

describe("overlapsValidatorData", () => {
  it.each([
    ["validators", join(NODE_ROOT, "nimbus", "validators")],
    ["secrets", join(NODE_ROOT, "nimbus", "secrets")],
    ["hold", join(NODE_ROOT, "hold")],
    ["a folder in hold", join(NODE_ROOT, "hold", "0xab-1", "validator")],
    [
      "the slashing DB",
      join(NODE_ROOT, "nimbus", "validators", "slashing_protection.sqlite3"),
    ],
    ["the Nimbus folder", join(NODE_ROOT, "nimbus")],
    ["the node root", NODE_ROOT],
    ["userData", "/user-data"],
    ["the disk root", "/"],
    ["a path with ..", join(NODE_ROOT, "geth", "..", "hold")],
  ])("refuses %s", (_, path) => {
    expect(overlapsValidatorData(path, NODE_ROOT)).toBe(true);
  });

  it.each([
    ["the default chain data", join("/user-data", "cointmu-chaindata")],
    ["the geth folder of the node root", join(NODE_ROOT, "geth")],
    ["the Nimbus database", join(NODE_ROOT, "nimbus", "db")],
    ["a sibling with a longer name", join(NODE_ROOT, "holder")],
    ["another drive", "/mnt/disk/chain"],
  ])("allows %s", (_, path) => {
    expect(overlapsValidatorData(path, NODE_ROOT)).toBe(false);
  });
});

describe("assertOutsideValidatorData", () => {
  it("throws a typed error that names the path", () => {
    const path = join(NODE_ROOT, "hold");

    expect(() => assertOutsideValidatorData(path, NODE_ROOT)).toThrow(
      ValidatorDataPathError,
    );
    expect(() => assertOutsideValidatorData(path, NODE_ROOT)).toThrow(path);
  });

  it("passes a chain data folder", () => {
    expect(() =>
      assertOutsideValidatorData("/mnt/disk/chain", NODE_ROOT),
    ).not.toThrow();
  });
});
