import { describe, expect, it } from "vitest";
import { DEVNET } from "../network/networkProfiles";
import keyFixture from "../validatorKeys/fixtures/deposit-cli-v1.3.0.json";
import { SCRYPT_TEST_TIMEOUT_MS } from "../validatorKeys/keyVault.fixtures";
import { decryptKeystore } from "../validatorKeys/keystore";
import nimbus from "./fixtures/nimbus-exit-v26.11.2.json";
import { signVoluntaryExit } from "./voluntaryExit";

describe("signVoluntaryExit", { timeout: SCRYPT_TEST_TIMEOUT_MS }, () => {
  it("signs byte for byte what Nimbus's `deposits exit` posts", async () => {
    const params = DEVNET.chainParams;
    if (params === null) throw new Error("The devnet profile has no pins");
    const secret = await decryptKeystore(
      keyFixture.keystore,
      "throwaway-test-pw",
    );

    const signed = signVoluntaryExit(params, {
      secret,
      epoch: 2000,
      validatorIndex: 77,
    });

    expect(signed).toEqual(nimbus.body);
  });
});
