import { describe, expect, it } from "vitest";
import pins from "../../resources/node-binaries/pins.json";
import { gethSources, nimbusSources } from "./sources.js";

const GETH_COMMIT = "8f1cb1550562e2066276b9b815af025758e03926";
const NIMBUS_COMMIT = "a90a9dedca2e66221bc61a02fa2c996c86bc0e75";
const NIMBUS_ASSETS = [
  "nimbus-beacon-node_26.11.2_amd64.deb",
  "nimbus-eth2_Linux_amd64_26.11.2_a90a9ded.tar.gz",
  "nimbus-eth2_Linux_arm64v8_26.11.2_a90a9ded.tar.gz",
  "nimbus-eth2_macOS_arm64_26.11.2_a90a9ded.tar.gz",
  "nimbus-eth2_Windows_amd64_26.11.2_a90a9ded.tar.gz",
];

function pinnedSource(client, platform) {
  const { url, binaryPath } = pins[client].platforms[platform];
  return { url, binaryPath };
}

describe("gethSources", () => {
  it("reproduces the official Linux and Windows pins of 1.17.11", () => {
    const sources = gethSources("1.17.11", GETH_COMMIT);
    expect(sources.map((source) => source.platform)).toEqual([
      "linux-x64",
      "win32-x64",
    ]);
    for (const { platform, url, binaryPath, signatureUrl } of sources) {
      expect({ url, binaryPath }).toEqual(pinnedSource("geth", platform));
      expect(signatureUrl).toBe(`${url}.asc`);
    }
  });
});

describe("nimbusSources", () => {
  it("reproduces the three Nimbus 26.11.2 pins", () => {
    const sources = nimbusSources("26.11.2", NIMBUS_COMMIT, NIMBUS_ASSETS);
    expect(sources.map((source) => source.platform)).toEqual([
      "linux-x64",
      "win32-x64",
      "darwin-arm64",
    ]);
    for (const { platform, url, binaryPath, signatureUrl } of sources) {
      expect({ url, binaryPath }).toEqual(pinnedSource("nimbus", platform));
      expect(signatureUrl).toBeUndefined();
    }
  });

  it("names the archive the release lacks", () => {
    const withoutWindows = NIMBUS_ASSETS.filter(
      (name) => !name.includes("Windows"),
    );
    expect(() =>
      nimbusSources("26.11.2", NIMBUS_COMMIT, withoutWindows),
    ).toThrow(/nimbus-eth2_Windows_amd64_26.11.2_a90a9ded.tar.gz/);
  });
});
