// What the pinned Nimbus does with a validator key's password file and its
// slashing protection (phase 12, rulings V7 and V12). Runs Nimbus alone, with
// the devnet chain config, no peers and no execution client, and a key made
// for this run only, so nothing leaves the machine and nothing is signed.
//
// Runs only with NIMBUS_E2E=1 (the windows-nimbus-check and linux-nimbus-check
// jobs, or locally). NIMBUS_E2E_USER_DATA picks the folder that holds the
// installed binary; the node data goes to a new temporary folder.
import { execFile, spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: () => tmpdir(), isPackaged: false },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { getNimbusPorts, resolveNimbusPorts } from "../geth/process/ports";
import { DEVNET } from "../network/networkProfiles";
import { prepareNodeFiles, type NodeFiles } from "../node/nodeFiles";
import { ensureNodeBinary, nodeBinRoot } from "../nodeBinaries";
import {
  createVerifiedKeystore,
  deriveSigningKey,
  generateValidatorMnemonic,
  signingKeyPath,
} from "../validatorKeys";
import {
  pubkeyOf,
  removePasswordFiles,
  writeActiveKeystore,
  writePasswordFile,
} from "../validatorKeys/keyFiles";
import { generatePassword } from "../validatorKeys/passwordStore";
import {
  createKeymanagerClient,
  type KeymanagerClient,
} from "./keymanagerClient";
import { buildNimbusArgs } from "./nimbusArgs";
import { spawnNimbus, type NimbusHandle } from "./nimbusProcess";

const IS_ENABLED = process.env.NIMBUS_E2E === "1";
const WORK_DIR = mkdtempSync(join(tmpdir(), "cointmu-nimbus-key-"));
const USER_DATA = process.env.NIMBUS_E2E_USER_DATA || WORK_DIR;
const NODE_ROOT = join(WORK_DIR, "node");
const EVIDENCE_DIR = process.env.NIMBUS_E2E_EVIDENCE_DIR || WORK_DIR;
const CHAIN_CONFIG = join(__dirname, "..", "network", "chain-config", "devnet");
const SUPERVISOR = join(
  process.cwd(),
  "resources",
  "bin",
  "win",
  "node-supervisor.exe",
);
const FEE_RECIPIENT = `0x${"11".repeat(20)}`;
// Nothing listens there: the key is never asked to sign.
const DEAD_ENGINE_PORT = 1;
const INSTALL_TIMEOUT_MS = 600_000;
const SCENARIO_TIMEOUT_MS = 600_000;
const LISTED_TIMEOUT_MS = 120_000;
/** How long the key must stay loaded without its password file: 5 slots. */
const WATCH_MS = 30_000;
const POLL_MS = 1000;

const execFileAsync = promisify(execFile);
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

interface Run {
  readonly handle: NimbusHandle;
  readonly lines: string[];
  readonly api: KeymanagerClient;
}

let binary = "";
let files: NodeFiles;
let pubkey = "";
let password = "";
const results: Record<string, unknown> = {};

async function startNimbus(): Promise<Run> {
  await resolveNimbusPorts();
  const lines: string[] = [];
  const handle = await spawnNimbus({
    args: buildNimbusArgs({
      files,
      authRpcPort: DEAD_ENGINE_PORT,
      ports: getNimbusPorts(),
      bootstrapEnrs: [],
      feeRecipient: null,
      checkpoint: null,
    }),
    nodeRoot: NODE_ROOT,
    resolveLaunch: async () => ({ binaryPath: binary, env: process.env }),
    spawn,
    platform: process.platform,
    supervisor: SUPERVISOR,
    onLine: (line) => lines.push(line),
  });
  if (handle === null) throw new Error("Nimbus did not start");
  const api = createKeymanagerClient({
    port: () => getNimbusPorts().keymanager,
    tokenPath: files.keymanagerTokenPath,
    fetch,
  });
  return { handle, lines, api };
}

/**
 * Waits until the keymanager answers.
 * @returns The keys it lists, or the exit code of a Nimbus that ended first.
 */
function firstOutcome(
  run: Run,
): Promise<{ keys: string[] } | { exitCode: number | null }> {
  return Promise.race([
    firstList(run).then((keys) => ({ keys })),
    run.handle.exited.then((exitCode) => ({ exitCode })),
  ]);
}

async function firstList(run: Run): Promise<string[]> {
  const deadline = Date.now() + LISTED_TIMEOUT_MS;
  for (;;) {
    try {
      return await run.api.listKeystores();
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await sleep(POLL_MS);
    }
  }
}

async function stopAndSave(run: Run, name: string): Promise<void> {
  await run.handle.stop();
  await writeFile(join(EVIDENCE_DIR, name), run.lines.join("\n"));
}

/** `slashingdb export` of the key; the parsed file, or the failure's text. */
async function exportSlashing(name: string): Promise<unknown> {
  const out = join(WORK_DIR, name);
  try {
    await execFileAsync(
      binary,
      [
        "slashingdb",
        "export",
        `--network=${files.networkDir}`,
        `--data-dir=${files.nimbusDataDir}`,
        `--validator=${pubkey}`,
        out,
      ],
      { windowsHide: true, timeout: LISTED_TIMEOUT_MS },
    );
    return JSON.parse(await readFile(out, "utf8"));
  } catch (error) {
    return { failed: String(error) };
  }
}

describe.runIf(IS_ENABLED)("Nimbus and the validator key files", () => {
  beforeAll(async () => {
    await mkdir(EVIDENCE_DIR, { recursive: true });
    binary = await ensureNodeBinary("nimbus", {
      binRoot: nodeBinRoot(USER_DATA),
      confirmDownload: async () => true,
      fetchImpl: (url: string, init?: RequestInit) => fetch(url, init),
    });
    files = await prepareNodeFiles(
      NODE_ROOT,
      { ...DEVNET, endpoints: [] },
      CHAIN_CONFIG,
    );
    password = generatePassword();
    const keystore = await createVerifiedKeystore({
      secret: deriveSigningKey(generateValidatorMnemonic(), 0),
      password,
      path: signingKeyPath(0),
    });
    pubkey = pubkeyOf(keystore);
    await writeActiveKeystore(NODE_ROOT, keystore);
  }, INSTALL_TIMEOUT_MS);

  afterAll(async () => {
    await writeFile(
      join(EVIDENCE_DIR, "key-load-results.json"),
      JSON.stringify(results, null, 2),
    );
    console.log(JSON.stringify(results, null, 2));
    await rm(WORK_DIR, { recursive: true, force: true });
  });

  it(
    "keeps the key loaded after its password file is gone",
    async () => {
      await writePasswordFile(NODE_ROOT, pubkey, password);
      const run = await startNimbus();
      try {
        expect(await firstOutcome(run)).toEqual({ keys: [pubkey] });
        expect(await removePasswordFiles(NODE_ROOT, pubkey)).toBe(1);
        const logged = run.lines.length;

        await run.api.setFeeRecipient(pubkey, FEE_RECIPIENT);
        expect((await run.api.getFeeRecipient(pubkey)).toLowerCase()).toBe(
          FEE_RECIPIENT,
        );
        results.exportWhileRunning = await exportSlashing("running.json");
        const until = Date.now() + WATCH_MS;
        while (Date.now() < until) {
          expect(await run.api.listKeystores()).toEqual([pubkey]);
          await sleep(POLL_MS);
        }

        const later = run.lines.slice(logged).join("\n");
        expect(later).not.toMatch(/secrets|password/i);
      } finally {
        await stopAndSave(run, "nimbus-key-load.log");
      }
      results.exportAfterStop = await exportSlashing("stopped.json");
      expect(results.exportAfterStop).toMatchObject({
        metadata: { interchange_format_version: "5" },
      });
    },
    SCENARIO_TIMEOUT_MS,
  );

  it(
    "does not load the key when the password file is missing at the start",
    async () => {
      // A failed first test can leave the file behind.
      await removePasswordFiles(NODE_ROOT, pubkey);
      const run = await startNimbus();
      try {
        const outcome = await firstOutcome(run);
        results.startWithoutPassword = outcome;
        expect(outcome).not.toEqual({ keys: [pubkey] });
      } finally {
        await stopAndSave(run, "nimbus-no-password.log");
      }
    },
    SCENARIO_TIMEOUT_MS,
  );
});
