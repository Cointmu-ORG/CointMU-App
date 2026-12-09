import { ssz } from "@lodestar/types";
import { describe, expect, it } from "vitest";
import {
  computeDomain,
  computeSigningRoot,
  DOMAIN_DEPOSIT,
  ZERO_ROOT,
} from "./signingDomain";

// The deposit domain of Ethereum mainnet (genesis fork version 0x00000000).
const MAINNET_DEPOSIT_DOMAIN =
  "03000000f5a5fd42d16a20302798ef6ed309979b43003d2320d9f0e8ea9831a9";

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

describe("computeDomain", () => {
  it("gives the mainnet deposit domain", () => {
    const domain = computeDomain(DOMAIN_DEPOSIT, new Uint8Array(4), ZERO_ROOT);
    expect(hex(domain)).toBe(MAINNET_DEPOSIT_DOMAIN);
  });

  it("depends on the genesis validators root", () => {
    const root = new Uint8Array(32).fill(1);
    const domain = computeDomain(DOMAIN_DEPOSIT, new Uint8Array(4), root);
    expect(hex(domain)).not.toBe(MAINNET_DEPOSIT_DOMAIN);
    expect(hex(domain.subarray(0, 4))).toBe("03000000");
  });
});

describe("computeSigningRoot", () => {
  it("is the SigningData root of the object root and the domain", () => {
    const domain = computeDomain(DOMAIN_DEPOSIT, new Uint8Array(4), ZERO_ROOT);
    const fork = {
      currentVersion: new Uint8Array(4),
      genesisValidatorsRoot: ZERO_ROOT,
    };
    const expected = ssz.phase0.SigningData.hashTreeRoot({
      objectRoot: ssz.phase0.ForkData.hashTreeRoot(fork),
      domain,
    });
    expect(computeSigningRoot(ssz.phase0.ForkData, fork, domain)).toEqual(
      expected,
    );
  });
});
