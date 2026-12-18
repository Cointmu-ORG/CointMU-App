import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmod,
  copyFile,
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { findChainConfigMismatches } from "../network/chainConfigFiles";
import type { NetworkProfile } from "../network/networkProfiles";

const SECRET_BYTES = 32;
const HEX_SECRET = /^[0-9a-f]{64}$/;
// Nimbus refuses a data, validators or secrets folder others can read (doc 2.3).
const OWNER_ONLY_DIR = 0o700;
const OWNER_ONLY_FILE = 0o600;
const ERROR_NOT_FOUND = "ENOENT";
const TEMP_SUFFIX = ".tmp";

const runFile = promisify(execFile);
// The paths, joined with a character no Windows path contains.
const OWNER_ONLY_PATHS_ENV = "COINTMU_OWNER_ONLY_PATHS";
const PATH_SEPARATOR = "|";
// Nimbus accepts exactly one ACE: the process's own user (token SID), full
// control, OI|CI on a folder and no flag on a file, so a file that inherits
// its folder's ACE is refused (nim-stew checkCurrentUserOnlyACL). A fresh
// protected DACL drops the explicit BUILTIN\Administrators ACE an elevated
// process's new folders get, which icacls /inheritance:r /grant:r keeps.
const OWNER_ONLY_ACL_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User",
  `foreach ($path in $env:${OWNER_ONLY_PATHS_ENV}.Split('${PATH_SEPARATOR}')) {`,
  "  if ([IO.Directory]::Exists($path)) {",
  "    $item = New-Object IO.DirectoryInfo $path",
  "    $acl = New-Object Security.AccessControl.DirectorySecurity",
  "    $inherit = 'ContainerInherit,ObjectInherit'",
  "  } else {",
  "    $item = New-Object IO.FileInfo $path",
  "    $acl = New-Object Security.AccessControl.FileSecurity",
  "    $inherit = 'None'",
  "  }",
  "  $rule = New-Object Security.AccessControl.FileSystemAccessRule($sid, 'FullControl', $inherit, 'None', 'Allow')",
  "  $acl.SetAccessRuleProtection($true, $false)",
  "  $acl.AddAccessRule($rule)",
  // .NET, not Set-Acl: a PSModulePath inherited from pwsh 7 breaks autoload.
  "  $item.SetAccessControl($acl)",
  "}",
].join("\n");

export class ChainConfigMismatchError extends Error {
  override name = "ChainConfigMismatchError";
}

/** Paths every full-mode process reads (doc 2.3 layout). */
export interface NodeFiles {
  /** Nimbus --network: the profile's pinned chain config. */
  readonly networkDir: string;
  readonly genesisJsonPath: string;
  readonly bootEnrPath: string;
  readonly jwtPath: string;
  readonly keymanagerTokenPath: string;
  readonly nimbusDataDir: string;
  readonly holdDir: string;
}

async function readIfExists(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === ERROR_NOT_FOUND) return null;
    throw err;
  }
}

/** Keeps a 32-byte hex secret, or writes a new one (temp file, then rename). */
async function ensureSecret(path: string): Promise<void> {
  const current = await readIfExists(path);
  if (current !== null && HEX_SECRET.test(current)) {
    await chmod(path, OWNER_ONLY_FILE);
    return;
  }
  await writeOwnerOnlyFile(path, randomBytes(SECRET_BYTES).toString("hex"));
}

/** Gives existing files and folders the one-ACE user-only ACL Nimbus checks [S24]. */
async function restrictToUserOnWindows(
  paths: readonly string[],
): Promise<void> {
  await runFile(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", OWNER_ONLY_ACL_SCRIPT],
    {
      windowsHide: true,
      env: {
        ...process.env,
        [OWNER_ONLY_PATHS_ENV]: paths.join(PATH_SEPARATOR),
      },
    },
  );
}

/**
 * Writes a file only its user can read: 0600 on POSIX, a user-only ACL on
 * Windows. A temp file and a rename, so it is never half there.
 */
export async function writeOwnerOnlyFile(
  path: string,
  text: string,
): Promise<void> {
  const temp = path + TEMP_SUFFIX;
  if (process.platform === "win32") {
    // Restricted while still empty; the write and the rename keep the ACL.
    await writeFile(temp, "");
    await restrictToUserOnWindows([temp]);
  }
  await writeFile(temp, text, { mode: OWNER_ONLY_FILE });
  await rename(temp, path);
}

/** 0700 on POSIX; on Windows the one-ACE user-only ACL Nimbus checks [S24]. */
export async function makeOwnerOnlyDirs(
  dirs: readonly string[],
): Promise<void> {
  for (const dir of dirs) {
    await mkdir(dir, { recursive: true, mode: OWNER_ONLY_DIR });
    if (process.platform !== "win32") await chmod(dir, OWNER_ONLY_DIR);
  }
  if (process.platform === "win32") await restrictToUserOnWindows(dirs);
}

async function copyChainConfig(
  profile: NetworkProfile,
  sourceDir: string,
  networkDir: string,
): Promise<void> {
  await mkdir(networkDir, { recursive: true });
  for (const { name } of profile.chainConfig) {
    await copyFile(join(sourceDir, name), join(networkDir, name));
  }
  const mismatches = await findChainConfigMismatches(
    networkDir,
    profile.chainConfig,
  );
  if (mismatches.length > 0) {
    throw new ChainConfigMismatchError(
      `Chain config of ${profile.id} does not match its pins: ${mismatches.join(", ")}`,
    );
  }
}

/**
 * @param root - The node root, `<userData>/node`.
 * @param profileId - The active network profile's id.
 * @returns Where prepareNodeFiles puts each file; nothing is created.
 */
export function nodeFilePaths(root: string, profileId: string): NodeFiles {
  const networkDir = join(root, "chain-config", profileId);
  return {
    networkDir,
    genesisJsonPath: join(networkDir, "genesis.json"),
    bootEnrPath: join(networkDir, "boot_enr.yaml"),
    jwtPath: join(root, "jwt.hex"),
    keymanagerTokenPath: join(root, "keymanager.token"),
    nimbusDataDir: join(root, "nimbus"),
    holdDir: join(root, "hold"),
  };
}

/**
 * Prepares the files of a full-mode start (doc 2.3 step 2): the profile's
 * chain config copied and checked against its sha256 pins (N12), jwt.hex and
 * keymanager.token (32 random bytes, 0600, kept across runs), and the owner-only
 * Nimbus folders.
 * @param root - The node root, `<userData>/node`.
 * @param profile - The active network profile.
 * @param sourceDir - The packaged chain config folder of that profile.
 * @returns The paths the processes read.
 * @throws {ChainConfigMismatchError} When a copied file differs from its pin.
 */
export async function prepareNodeFiles(
  root: string,
  profile: NetworkProfile,
  sourceDir: string,
): Promise<NodeFiles> {
  const files = nodeFilePaths(root, profile.id);
  const { networkDir, nimbusDataDir } = files;
  await mkdir(root, { recursive: true });
  await copyChainConfig(profile, sourceDir, networkDir);
  await ensureSecret(files.jwtPath);
  await ensureSecret(files.keymanagerTokenPath);
  await makeOwnerOnlyDirs([
    nimbusDataDir,
    join(nimbusDataDir, "validators"),
    join(nimbusDataDir, "secrets"),
    files.holdDir,
  ]);
  return files;
}
