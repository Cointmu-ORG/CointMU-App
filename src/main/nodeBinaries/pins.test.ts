import { describe, expect, it } from "vitest";
import pinsJson from "../../../resources/node-binaries/pins.json";
import { NodeBinaryErrorCode } from "./nodeBinaryError";
import {
  currentPlatformKey,
  getBinaryPin,
  type NodeClient,
  type PlatformKey,
} from "./pins";

const SHA256_RE = /^[0-9a-f]{64}$/;
const CLIENTS: readonly NodeClient[] = ["geth", "nimbus"];
const PLATFORM_KEYS: readonly PlatformKey[] = [
  "linux-x64",
  "win32-x64",
  "darwin-arm64",
];

function pinnedEntries() {
  return CLIENTS.flatMap((client) =>
    PLATFORM_KEYS.filter((key) => key in pinsJson[client].platforms).map(
      (key) => getBinaryPin(client, key),
    ),
  );
}

describe("pins.json", () => {
  it("pins every entry by sha256, size, https url and a relative member path", () => {
    const entries = pinnedEntries();
    expect(entries.length).toBe(6);
    for (const pin of entries) {
      expect(pin.archiveSha256).toMatch(SHA256_RE);
      expect(pin.binarySha256).toMatch(SHA256_RE);
      expect(Number.isInteger(pin.archiveBytes)).toBe(true);
      expect(pin.archiveBytes).toBeGreaterThan(0);
      expect(pin.url.startsWith("https://")).toBe(true);
      expect(pin.binaryPath.startsWith("/")).toBe(false);
      expect(pin.binaryPath.split("/")).not.toContain("..");
    }
  });

  it("names each client's pinned version in its urls", () => {
    for (const pin of pinnedEntries()) {
      expect(pin.url).toContain(pin.version);
    }
  });

  it("returns the macOS Nimbus binary hash from doc 2.1", () => {
    expect(getBinaryPin("nimbus", "darwin-arm64").binarySha256).toBe(
      "9f3f45367af65e32c227b37848a65f969fc8900ec203bc378084bafcb412a705",
    );
  });
});

describe("getBinaryPin", () => {
  it("returns the macOS geth that both release runners built (dry run 47985222275)", () => {
    expect(getBinaryPin("geth", "darwin-arm64")).toEqual({
      client: "geth",
      version: "1.17.11",
      forks: pinsJson.geth.forks,
      url: "https://github.com/Cointmu-ORG/CointMU-App/releases/download/geth-darwin-1.17.11/geth-darwin-arm64-1.17.11-8f1cb155.tar.gz",
      archiveSha256:
        "f02cf41335db4254279146c30dd950440147945227f9a23493058d95064e7c8f",
      archiveBytes: 22833514,
      binaryPath: "geth-darwin-arm64-1.17.11-8f1cb155/geth",
      binarySha256:
        "fcc9db7cbe3f39e0fc3a1be1be7f6c441ce216ba04ae18869cbcb2e62a2c40e4",
    });
  });

  it("refuses a platform with no key", () => {
    expect(currentPlatformKey("linux", "arm64")).toBeNull();
    expect(() => getBinaryPin("geth", null)).toThrow(
      expect.objectContaining({
        code: NodeBinaryErrorCode.UNSUPPORTED_PLATFORM,
      }),
    );
  });

  it("maps the supported platforms to their keys", () => {
    expect(currentPlatformKey("linux", "x64")).toBe("linux-x64");
    expect(currentPlatformKey("win32", "x64")).toBe("win32-x64");
    expect(currentPlatformKey("darwin", "arm64")).toBe("darwin-arm64");
  });
});
