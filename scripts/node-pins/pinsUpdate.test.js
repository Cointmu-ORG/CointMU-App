import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import pins from "../../resources/node-binaries/pins.json";
import { bumpPins, gethEnvValues } from "./pinsUpdate.js";

const GETH_ENV = readFileSync(
  join(__dirname, "..", "mac-geth", "geth.env"),
  "utf8",
);
const NEW_COMMIT = "abcdef1234567890abcdef1234567890abcdef12";
const LINUX_PIN = {
  url: "https://gethstore.blob.core.windows.net/builds/geth-linux-amd64-1.17.12-abcdef12.tar.gz",
  archiveSha256: "a".repeat(64),
  archiveBytes: 1,
  binaryPath: "geth-linux-amd64-1.17.12-abcdef12/geth",
  binarySha256: "b".repeat(64),
};

describe("bumpPins", () => {
  it("replaces one client's version and platforms and keeps the rest", () => {
    const bumped = bumpPins(pins, "geth", "1.17.12", {
      "linux-x64": LINUX_PIN,
    });
    expect(bumped.nimbus).toEqual(pins.nimbus);
    expect(bumped.geth).toEqual({
      version: "1.17.12",
      forks: pins.geth.forks,
      platforms: { "linux-x64": LINUX_PIN },
    });
    expect(pins.geth.version).toBe("1.17.11");
  });
});

describe("gethEnvValues", () => {
  it("points the macOS build at the new tag", () => {
    expect(gethEnvValues("1.17.12", NEW_COMMIT)).toEqual({
      GETH_TAG: "v1.17.12",
      GETH_VERSION: "1.17.12",
      GETH_COMMIT: NEW_COMMIT,
      GETH_ARCHIVE_DIR: "geth-darwin-arm64-1.17.12-abcdef12",
      GETH_RELEASE_TAG: "geth-darwin-1.17.12",
    });
  });

  it("names only keys that geth.env has", () => {
    for (const key of Object.keys(gethEnvValues("1.17.12", NEW_COMMIT))) {
      expect(GETH_ENV).toMatch(new RegExp(`^${key}=`, "m"));
    }
  });
});
