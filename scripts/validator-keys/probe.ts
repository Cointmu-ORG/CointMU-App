/**
 * CI-only main-process entry (built when VALIDATOR_KEYS_PROBE=1): runs the
 * bundled validatorKeys module once, so blst-probe.cjs can prove that the
 * packaged app loads blst and the other pinned libraries (doc 3.1).
 * Throwaway test inputs only.
 */
import fixture from "../../src/main/validatorKeys/fixtures/deposit-cli-v1.3.0.json";
import {
  buildDepositData,
  createVerifiedKeystore,
  deriveSigningKey,
  signingKeyPath,
  WithdrawalPrefix,
  withdrawalCredentials,
} from "../../src/main/validatorKeys";

const MNEMONIC = `${"abandon ".repeat(23)}art`;
const ADDRESS = "0x1111111111111111111111111111111111111111";
const EXPECTED = fixture.depositData["0x01"];

/**
 * @returns A one-line summary.
 * @throws Error if the bundled code disagrees with the deposit-cli fixture.
 */
export async function runValidatorKeysProbe(): Promise<string> {
  const secret = deriveSigningKey(MNEMONIC, 0);
  const deposit = buildDepositData({
    secret,
    withdrawalCredentials: withdrawalCredentials(
      WithdrawalPrefix.EXECUTION,
      ADDRESS,
    ),
    forkVersion: Buffer.from(EXPECTED.fork_version, "hex"),
  });
  if (JSON.stringify(deposit) !== JSON.stringify(EXPECTED)) {
    throw new Error("Bundled deposit data differs from the deposit-cli one");
  }
  const keystore = await createVerifiedKeystore({
    secret,
    password: "throwaway-test-pw",
    path: signingKeyPath(0),
  });
  return `deposit data matches; keystore ${keystore.pubkey.slice(0, 8)}… verified`;
}
