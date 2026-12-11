import { describe, expect, it } from "vitest";
import { parseGatewayEndpoints } from "./gatewayEndpoints";
import { EndpointKind } from "./networkProfiles";
import { NetworkConfigError } from "./networkConfigError";

const VAR = "MAIN_VITE_MAINNET_GATEWAYS";
const SHA256_BYTES = 32;
const PIN_A = Buffer.alloc(SHA256_BYTES, 1).toString("base64");
const PIN_B = Buffer.alloc(SHA256_BYTES, 2).toString("base64");

const INTERNAL = {
  id: "gw1",
  kind: EndpointKind.INTERNAL,
  rpcUrl: "https://192.0.2.7:8545",
  beaconUrl: "https://192.0.2.7:5052",
  pins: [PIN_A, PIN_B],
};
const PUBLIC = {
  id: "gw-public",
  kind: EndpointKind.PUBLIC,
  rpcUrl: "https://rpc.example.org",
  beaconUrl: "https://beacon.example.org",
  pins: [],
};

const parse = (value: unknown) =>
  parseGatewayEndpoints(VAR, JSON.stringify(value));

describe("parseGatewayEndpoints", () => {
  it.each([undefined, "", "  "])("gives no endpoints for %j", (raw) => {
    expect(parseGatewayEndpoints(VAR, raw)).toEqual([]);
  });

  it("reads an internal endpoint with its pins", () => {
    expect(parse([INTERNAL])).toEqual([INTERNAL]);
  });

  it("reads a public endpoint without pins", () => {
    expect(parse([PUBLIC])).toEqual([PUBLIC]);
  });

  it("keeps the order of the list", () => {
    expect(parse([PUBLIC, INTERNAL]).map((e) => e.id)).toEqual([
      "gw-public",
      "gw1",
    ]);
  });

  it("refuses an internal endpoint without a pin", () => {
    expect(() => parse([{ ...INTERNAL, pins: [] }])).toThrow(
      `${VAR}: endpoint gw1 is internal and needs at least one SPKI pin`,
    );
  });

  it.each([
    ["not base64", "%%%"],
    ["too short", Buffer.alloc(SHA256_BYTES - 1).toString("base64")],
  ])("refuses a pin that is %s", (_name, pin) => {
    expect(() => parse([{ ...INTERNAL, pins: [pin] }])).toThrow(
      NetworkConfigError,
    );
    expect(() => parse([{ ...PUBLIC, pins: [pin] }])).toThrow(
      `${VAR}: endpoint gw-public has an invalid SPKI pin`,
    );
  });

  it.each([
    ["plain http", "http://192.0.2.7:8545"],
    ["a path", "https://192.0.2.7:8545/rpc"],
    ["credentials", "https://user:pw@192.0.2.7:8545"],
    ["a query", "https://192.0.2.7:8545?key=1"],
    ["no URL", "192.0.2.7:8545"],
  ])("refuses an rpcUrl with %s", (_name, rpcUrl) => {
    expect(() => parse([{ ...INTERNAL, rpcUrl }])).toThrow(
      `${VAR}: endpoint gw1 rpcUrl must be a bare https origin`,
    );
  });

  it("refuses a bad beaconUrl", () => {
    expect(() =>
      parse([{ ...PUBLIC, beaconUrl: "http://beacon.example.org" }]),
    ).toThrow(
      `${VAR}: endpoint gw-public beaconUrl must be a bare https origin`,
    );
  });

  it("refuses an unknown kind", () => {
    expect(() => parse([{ ...INTERNAL, kind: "custom" }])).toThrow(
      `${VAR}: endpoint gw1 has an unknown kind`,
    );
  });

  it("refuses two endpoints with the same id", () => {
    expect(() => parse([INTERNAL, { ...PUBLIC, id: "gw1" }])).toThrow(
      `${VAR}: endpoint id gw1 appears twice`,
    );
  });

  it.each([
    ["not JSON", "[{"],
    ["not a list", JSON.stringify(INTERNAL)],
    ["an entry that is no object", JSON.stringify(["gw1"])],
    ["an entry without an id", JSON.stringify([{ ...INTERNAL, id: "" }])],
    ["pins that are no list", JSON.stringify([{ ...INTERNAL, pins: PIN_A }])],
  ])("refuses %s", (_name, raw) => {
    expect(() => parseGatewayEndpoints(VAR, raw)).toThrow(NetworkConfigError);
  });
});
