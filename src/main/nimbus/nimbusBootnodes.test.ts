import { describe, expect, it } from "vitest";
import { NetworkConfigError } from "../network/networkConfigError";
import { nimbusBootstrapEnrs, parseBootEnrs } from "./nimbusBootnodes";

// Shape of an ENR (RFC 4648 base64url after "enr:"); not a real node.
const ENR_A =
  "enr:-Iq4QJk4WqRkjsX5c2CXtOra6HnxN-BMXnWhmhEQO9Bn9iABTJGdjUOurM7Btj1ouKaFkvTRoju5vz2GPmVON2dffQKGAX53x8JigmlkgnY0";
const ENR_B =
  "enr:-KG4QOtcP9X1FbIMOe17QNMKqDxCpm14jcX5tiOE4_TyMrFqbmhPZHK_ZPG2Gxb1GE2xdtodOfx9-cgvNtxnRyHEmC0";

describe("parseBootEnrs", () => {
  it("reads an empty file as no ENR", () => {
    expect(parseBootEnrs("")).toEqual([]);
  });

  it("reads a YAML list with plain and quoted entries", () => {
    expect(parseBootEnrs(`# boot nodes\n- ${ENR_A}\n- "${ENR_B}"\n`)).toEqual([
      ENR_A,
      ENR_B,
    ]);
  });

  it("throws on a line that is not an ENR", () => {
    expect(() => parseBootEnrs("- enode://abc@192.0.2.1:30303")).toThrow(
      NetworkConfigError,
    );
  });
});

describe("nimbusBootstrapEnrs", () => {
  it("joins the pinned file and the build list without duplicates", () => {
    expect(nimbusBootstrapEnrs(`- ${ENR_A}`, `${ENR_A},${ENR_B}`)).toEqual([
      ENR_A,
      ENR_B,
    ]);
  });

  it("is empty with an empty file and no build value", () => {
    expect(nimbusBootstrapEnrs("", undefined)).toEqual([]);
  });

  it("throws on an invalid build value", () => {
    expect(() => nimbusBootstrapEnrs("", "enr:")).toThrow(NetworkConfigError);
  });
});
