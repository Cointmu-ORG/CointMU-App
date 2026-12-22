import { mkdir, readdir, rename } from "node:fs/promises";
import { join } from "node:path";

/** Nimbus's exit code when doppelganger detection saw a key live (N10). */
export const DOPPELGANGER_EXIT_CODE = 129;
export const NIMBUS_MAX_RESTARTS = 3;
export const NIMBUS_RESTART_WINDOW_MS = 600_000;
export const NIMBUS_RESTART_DELAYS_MS: readonly number[] = [
  5_000, 15_000, 45_000,
];
const OWNER_ONLY_DIR = 0o700;
const ERROR_NOT_FOUND = "ENOENT";

export type NimbusExitAction =
  | { readonly kind: "stopped" }
  | { readonly kind: "hold-keys-and-restart" }
  | { readonly kind: "restart"; readonly delayMs: number }
  | { readonly kind: "give-up" };

export interface NimbusExitInput {
  readonly code: number | null;
  /** The app asked Nimbus to stop. */
  readonly isIntentional: boolean;
  /** validators/ holds at least one key. */
  readonly hasKeys: boolean;
  /** When earlier unintended exits happened. */
  readonly exitTimesMs: readonly number[];
  readonly nowMs: number;
}

/**
 * What to do after Nimbus exits (design 2.3): exit 129 with a key moves the
 * keys to hold/ and restarts without them; any other exit restarts after
 * 5, 15 and 45 s, and the 4th within 10 minutes gives up.
 * @param input - See NimbusExitInput.
 * @returns The action.
 */
export function decideNimbusExit(input: NimbusExitInput): NimbusExitAction {
  if (input.isIntentional) return { kind: "stopped" };
  if (input.code === DOPPELGANGER_EXIT_CODE && input.hasKeys) {
    return { kind: "hold-keys-and-restart" };
  }
  const recent = input.exitTimesMs.filter(
    (at) => input.nowMs - at <= NIMBUS_RESTART_WINDOW_MS,
  ).length;
  if (recent >= NIMBUS_MAX_RESTARTS) return { kind: "give-up" };
  return { kind: "restart", delayMs: NIMBUS_RESTART_DELAYS_MS[recent] };
}

async function listIfExists(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === ERROR_NOT_FOUND) return [];
    throw err;
  }
}

/**
 * A key's folder is named after its BLS public key. Nimbus v26.11.2 also keeps
 * its slashing protection database (`slashing_protection.sqlite3` and its
 * -shm/-wal files) in validators/; that is not a key and never moves.
 */
const PUBKEY_FOLDER_RE = /^0x[0-9a-f]{96}$/i;

async function listPubkeys(validators: string): Promise<string[]> {
  return (await listIfExists(validators))
    .filter((name) => PUBKEY_FOLDER_RE.test(name))
    .sort();
}

/**
 * @param root - The node root, `<userData>/node`.
 * @returns Whether Nimbus's validators folder holds a key.
 */
export async function hasValidatorKeys(root: string): Promise<boolean> {
  return (await listPubkeys(join(root, "nimbus", "validators"))).length > 0;
}

/**
 * Moves validator keys, keystore and secret together, out of Nimbus's reach
 * into `hold/<pubkey>-<nowMs>/` (N10). Nothing is deleted.
 * @param root - The node root, `<userData>/node`.
 * @param nowMs - Names the hold folder, so a later hold never overwrites one.
 * @param shouldHold - Picks the keys to move; every key by default.
 * @param onMoved - Hears each key once it moved, before the next one (minor 8).
 * @returns The pubkeys moved.
 * @throws When a key cannot be moved; that key stays where it was, and the
 *   caller must not restart Nimbus.
 */
export async function moveValidatorKeysToHold(
  root: string,
  nowMs: number,
  shouldHold: (pubkey: string) => boolean = () => true,
  onMoved: (pubkey: string) => void = () => undefined,
): Promise<readonly string[]> {
  const validators = join(root, "nimbus", "validators");
  const secrets = join(root, "nimbus", "secrets");
  const moved: string[] = [];
  for (const pubkey of (await listPubkeys(validators)).filter(shouldHold)) {
    const target = join(root, "hold", `${pubkey}-${nowMs}`);
    await mkdir(target, { mode: OWNER_ONLY_DIR });
    await rename(join(validators, pubkey), join(target, "validator"));
    try {
      await rename(join(secrets, pubkey), join(target, "secret"));
    } catch (err) {
      // A keystore without its secret cannot be loaded; it is held anyway.
      if ((err as NodeJS.ErrnoException).code !== ERROR_NOT_FOUND) throw err;
    }
    moved.push(pubkey);
    onMoved(pubkey);
  }
  return moved;
}
