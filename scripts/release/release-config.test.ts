import { encodeRlp, hexlify, SigningKey, toBeHex, toUtf8Bytes } from "ethers";
import { describe, expect, it } from "vitest";
import { DEVNET, MAINNET } from "../../src/main/network/networkProfiles";
import { enrIpv4, findReleaseProblems } from "./release-config";

const SERVERS = ["192.0.2.1", "192.0.2.2", "192.0.2.3"];
const ELSEWHERE = "198.51.100.9";
const PIN = Buffer.alloc(32, 1).toString("base64");

const text = (value: string): string => hexlify(toUtf8Bytes(value));

function enr(ip: string): string {
  const record = encodeRlp([
    `0x${"11".repeat(64)}`,
    "0x01",
    text("id"),
    text("v4"),
    text("ip"),
    hexlify(Uint8Array.from(ip.split(".").map(Number))),
  ]);
  return `enr:${Buffer.from(record.slice(2), "hex").toString("base64url")}`;
}

function enode(ip: string, index: number): string {
  const key = new SigningKey(toBeHex(index + 1, 32)).publicKey;
  return `enode://${key.slice("0x04".length)}@${ip}:30303`;
}

const gateways = (ips: readonly string[]): string =>
  JSON.stringify(
    ips.map((ip, i) => ({
      id: `server-${i}`,
      kind: "internal",
      rpcUrl: `https://${ip}:8588`,
      beaconUrl: `https://${ip}:8589`,
      pins: [PIN],
    })),
  );

// The devnet profile stands in for a mainnet profile with real values.
const COMPLETE = {
  profile: DEVNET,
  gateways: gateways(SERVERS),
  enodes: SERVERS.map(enode).join(","),
  enrs: SERVERS.map(enr).join(","),
};

describe("enrIpv4", () => {
  it("reads the address of a record", () => {
    expect(enrIpv4(enr("192.0.2.1"))).toBe("192.0.2.1");
  });

  it("answers null for a record that does not decode", () => {
    expect(enrIpv4("enr:AAAA")).toBeNull();
  });
});

describe("findReleaseProblems", () => {
  it("accepts a build with every 1912 value", () => {
    expect(findReleaseProblems(COMPLETE)).toEqual([]);
  });

  it("refuses a profile without chain parameters", () => {
    const profile = { ...MAINNET, chainParams: null };

    expect(findReleaseProblems({ ...COMPLETE, profile })).toEqual([
      expect.stringContaining("placeholder chain config"),
    ]);
  });

  it("refuses a build without gateways", () => {
    expect(findReleaseProblems({ ...COMPLETE, gateways: undefined })).toContain(
      "MAINNET_GATEWAYS names 0 servers, a release needs 3",
    );
  });

  it("refuses a gateway list that does not parse", () => {
    expect(findReleaseProblems({ ...COMPLETE, gateways: "[" })).toContain(
      "MAINNET_GATEWAYS is not valid JSON",
    );
  });

  it.each([
    ["enodes", "BOOTNODE_ENODE", enode(ELSEWHERE, 9)],
    ["enrs", "BOOTNODE_ENR", enr(ELSEWHERE)],
  ] as const)("refuses %s of another network", (field, name, foreign) => {
    const problems = findReleaseProblems({ ...COMPLETE, [field]: foreign });

    expect(problems).toEqual([
      `${name}: 1 of 1 entries are not on a server of MAINNET_GATEWAYS`,
      `${name}: 3 of 3 servers have no entry`,
    ]);
  });

  it("refuses a server without a beacon boot node", () => {
    const enrs = SERVERS.slice(1).map(enr).join(",");

    expect(findReleaseProblems({ ...COMPLETE, enrs })).toEqual([
      "BOOTNODE_ENR: 1 of 3 servers have no entry",
    ]);
  });

  it("refuses an old enode left beside the new ones", () => {
    const enodes = `${COMPLETE.enodes},${enode(SERVERS[0], 9)}`;

    expect(findReleaseProblems({ ...COMPLETE, enodes })).toEqual([
      "BOOTNODE_ENODE: more entries than servers",
    ]);
  });

  it("never prints an address or a pin", () => {
    const problems = findReleaseProblems({
      ...COMPLETE,
      enodes: enode(ELSEWHERE, 9),
      enrs: "enr:bad!",
    }).join("\n");

    expect(problems).not.toMatch(/\d+\.\d+\.\d+\.\d+|enr:|enode:/);
    expect(problems).not.toContain(PIN);
  });
});
