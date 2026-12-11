import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEVNET } from "../network/networkProfiles";
import { ChainConfigMismatchError, prepareNodeFiles } from "./nodeFiles";

// The devnet profile's pinned files, as packaged next to the app.
const SOURCE_DIR = join(__dirname, "..", "network", "chain-config", "devnet");
const PROFILE = { ...DEVNET, endpoints: [] };
const HEX_32_BYTES = /^[0-9a-f]{64}$/;
const OWNER_ONLY_DIR = 0o700;
const OWNER_ONLY_FILE = 0o600;
const PERMISSION_BITS = 0o777;
const isPosix = process.platform !== "win32";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "cointmu-node-files-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function modeOf(path: string): number {
  return statSync(path).mode & PERMISSION_BITS;
}

describe("prepareNodeFiles", () => {
  it("copies the profile files and verifies their sha256", async () => {
    const files = await prepareNodeFiles(root, PROFILE, SOURCE_DIR);

    expect(files.networkDir).toBe(join(root, "chain-config", "devnet"));
    for (const { name } of DEVNET.chainConfig) {
      expect(existsSync(join(files.networkDir, name))).toBe(true);
    }
    expect(files.genesisJsonPath).toBe(join(files.networkDir, "genesis.json"));
  });

  it("throws ChainConfigMismatchError when a copied file differs", async () => {
    const source = join(root, "tampered");
    mkdirSync(source);
    for (const { name } of DEVNET.chainConfig) {
      writeFileSync(join(source, name), readFileSync(join(SOURCE_DIR, name)));
    }
    writeFileSync(join(source, "config.yaml"), "PRESET_BASE: 'mainnet'\n");

    await expect(
      prepareNodeFiles(join(root, "node"), PROFILE, source),
    ).rejects.toThrow(ChainConfigMismatchError);
  });

  it("creates jwt.hex once and keeps it on the next run", async () => {
    const first = await prepareNodeFiles(root, PROFILE, SOURCE_DIR);
    const secret = readFileSync(first.jwtPath, "utf8");

    const second = await prepareNodeFiles(root, PROFILE, SOURCE_DIR);

    expect(secret).toMatch(HEX_32_BYTES);
    expect(readFileSync(second.jwtPath, "utf8")).toBe(secret);
  });

  it("replaces a jwt.hex that is not 64 hex characters", async () => {
    writeFileSync(join(root, "jwt.hex"), "");

    const files = await prepareNodeFiles(root, PROFILE, SOURCE_DIR);

    expect(readFileSync(files.jwtPath, "utf8")).toMatch(HEX_32_BYTES);
  });

  it("creates a keymanager token of 32 hex bytes", async () => {
    const files = await prepareNodeFiles(root, PROFILE, SOURCE_DIR);

    expect(readFileSync(files.keymanagerTokenPath, "utf8")).toMatch(
      HEX_32_BYTES,
    );
  });

  it.runIf(isPosix)(
    "creates nimbus, validators, secrets and hold as 0700 and the token as 0600",
    async () => {
      const files = await prepareNodeFiles(root, PROFILE, SOURCE_DIR);

      for (const dir of [
        files.nimbusDataDir,
        join(files.nimbusDataDir, "validators"),
        join(files.nimbusDataDir, "secrets"),
        join(root, "hold"),
      ]) {
        expect(modeOf(dir)).toBe(OWNER_ONLY_DIR);
      }
      expect(modeOf(files.keymanagerTokenPath)).toBe(OWNER_ONLY_FILE);
      expect(modeOf(files.jwtPath)).toBe(OWNER_ONLY_FILE);
    },
  );
});
