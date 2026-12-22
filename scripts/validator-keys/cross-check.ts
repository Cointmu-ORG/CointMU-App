/**
 * CI cross-check of src/main/validatorKeys against the pinned
 * ethstaker-deposit-cli v1.3.0 (docs/node-architecture-2.0.md 3.1, check 2).
 * Usage: node --conditions=import --import tsx \
 *   scripts/validator-keys/cross-check.ts <path to deposit binary>
 * (@lodestar/types exports only an "import" entry, and tsx loads src/main as
 * CommonJS, so `require` must take that entry.)
 * Every key, mnemonic and password here is a throwaway test value.
 */
import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import { DEVNET } from "../../src/main/network/networkProfiles";
import {
  buildDepositData,
  createVerifiedKeystore,
  decryptKeystore,
  type DepositDataJson,
  deriveSigningKey,
  signingKeyPath,
  WithdrawalPrefix,
  withdrawalCredentials,
} from "../../src/main/validatorKeys";

const run = promisify(execFile);

const MNEMONIC = `${"abandon ".repeat(23)}art`;
const PASSWORD = "throwaway-test-pw";
const ADDRESS = "0x1111111111111111111111111111111111111111";
const VALIDATOR_INDEX = 0;
const CHAIN_PARAMS = DEVNET.chainParams;
if (CHAIN_PARAMS === null) throw new Error("The devnet profile has no pins");
const withoutPrefix = (hex: string): string => hex.replace(/^0x/, "");
const FORK_VERSION_HEX = withoutPrefix(CHAIN_PARAMS.genesisForkVersion);
const CHAIN_SETTING = JSON.stringify({
  network_name: "cointmu-devnet",
  genesis_fork_version: FORK_VERSION_HEX,
  // Only exit messages use it, and this check makes none.
  exit_fork_version: FORK_VERSION_HEX,
  genesis_validator_root: withoutPrefix(CHAIN_PARAMS.genesisValidatorsRoot),
  multiplier: 1,
  min_activation_amount: 32,
  min_deposit_amount: 1,
});
const CLI_TIMEOUT_MS = 120_000;
const DEPOSIT_FIELDS: readonly (keyof DepositDataJson)[] = [
  "pubkey",
  "withdrawal_credentials",
  "amount",
  "signature",
  "deposit_message_root",
  "deposit_data_root",
  "fork_version",
];

interface CredentialCase {
  readonly name: string;
  readonly prefix: WithdrawalPrefix;
  readonly flags: readonly string[];
}

const CASES: readonly CredentialCase[] = [
  {
    name: "0x01",
    prefix: WithdrawalPrefix.EXECUTION,
    flags: ["--regular-withdrawal"],
  },
  {
    name: "0x02",
    prefix: WithdrawalPrefix.COMPOUNDING,
    flags: ["--compounding", "--amount", "32"],
  },
];

async function depositCli(cli: string, args: readonly string[]) {
  return run(cli, ["--language", "english", "--non_interactive", ...args], {
    timeout: CLI_TIMEOUT_MS,
  });
}

async function readCliOutput(folder: string) {
  const dir = path.join(folder, "validator_keys");
  const names = await readdir(dir);
  const read = async (prefix: string): Promise<unknown> => {
    const name = names.find((n) => n.startsWith(prefix));
    if (name === undefined) throw new Error(`deposit-cli wrote no ${prefix}*`);
    return JSON.parse(await readFile(path.join(dir, name), "utf8"));
  };
  const deposits = (await read("deposit_data-")) as DepositDataJson[];
  return { deposit: deposits[0], keystore: await read("keystore-") };
}

/** @returns Exit code of `deposit test-keystore`. */
async function testKeystore(cli: string, file: string, password: string) {
  try {
    await depositCli(cli, [
      "test-keystore",
      "--keystore",
      file,
      "--keystore_password",
      password,
    ]);
    return 0;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "number" ? code : -1;
  }
}

/** @returns The differences for one credential kind; empty when equal. */
async function checkCase(cli: string, work: string, c: CredentialCase) {
  const folder = path.join(work, c.name);
  await mkdir(folder);
  await depositCli(cli, [
    "--ignore_connectivity",
    "existing-mnemonic",
    "--mnemonic",
    MNEMONIC,
    "--mnemonic_language",
    "english",
    "--validator_start_index",
    String(VALIDATOR_INDEX),
    "--num_validators",
    "1",
    "--folder",
    folder,
    "--keystore_password",
    PASSWORD,
    "--withdrawal_address",
    ADDRESS,
    ...c.flags,
    "--devnet_chain_setting",
    CHAIN_SETTING,
  ]);
  const theirs = await readCliOutput(folder);
  const secret = deriveSigningKey(MNEMONIC, VALIDATOR_INDEX);
  const ours = buildDepositData({
    secret,
    withdrawalCredentials: withdrawalCredentials(c.prefix, ADDRESS),
    forkVersion: Buffer.from(FORK_VERSION_HEX, "hex"),
  });
  const problems = DEPOSIT_FIELDS.filter(
    (field) => ours[field] !== theirs.deposit[field],
  ).map((field) => `${field} differs`);

  const theirSecret = await decryptKeystore(theirs.keystore, PASSWORD);
  if (!Buffer.from(theirSecret).equals(Buffer.from(secret))) {
    problems.push("their keystore decrypts to another secret");
  }
  const ourFile = path.join(folder, "our-keystore.json");
  const ourKeystore = await createVerifiedKeystore({
    secret,
    password: PASSWORD,
    path: signingKeyPath(VALIDATOR_INDEX),
  });
  await writeFile(ourFile, JSON.stringify(ourKeystore));
  if ((await testKeystore(cli, ourFile, PASSWORD)) !== 0) {
    problems.push("deposit-cli cannot decrypt our keystore");
  }
  if ((await testKeystore(cli, ourFile, `${PASSWORD}-wrong`)) === 0) {
    problems.push("deposit-cli accepts a wrong password for our keystore");
  }
  return problems.map((problem) => `${c.name}: ${problem}`);
}

async function main(): Promise<number> {
  const cli = process.argv[2];
  if (cli === undefined) {
    console.error("Usage: cross-check.ts <path to deposit binary>");
    return 1;
  }
  const work = await mkdtemp(path.join(tmpdir(), "validator-keys-"));
  try {
    const problems: string[] = [];
    for (const c of CASES) problems.push(...(await checkCase(cli, work, c)));
    for (const problem of problems) console.error(`FAIL ${problem}`);
    if (problems.length === 0) {
      console.log(`OK ${CASES.map((c) => c.name).join(", ")} match`);
    }
    return problems.length === 0 ? 0 : 1;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
