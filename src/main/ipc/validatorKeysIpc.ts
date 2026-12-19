/**
 * The validator key commands of the renderer (N11): enum commands only, no
 * path, URL or public key comes in, and a failure goes out as its code only.
 */
import { writeFile } from "node:fs/promises";
import { dialog, ipcMain } from "electron";
import { VALIDATOR_KEY_CHANNELS as CHANNELS } from "../../bridge/ipc-channels";
import type { DialogText } from "../../bridge/types";
import type {
  ImportRequest,
  ValidatorKeyResult,
  ValidatorKeySummary,
} from "../../bridge/validator-keys";
import type { ChainParams } from "../network/networkProfiles";
import {
  CHECK_WORD_COUNT,
  createKeyCreation,
} from "../validatorKeys/createSession";
import {
  readImportFile,
  readKeystorePubkey,
} from "../validatorKeys/importFiles";
import {
  epochLengthMs,
  importValidatorKey,
  NO_SIGNING_EPOCHS,
} from "../validatorKeys/importKey";
import {
  readKeyRecord,
  readKeyState,
  type ValidatorKeyRecord,
} from "../validatorKeys/keyRecord";
import type { KeyVault } from "../validatorKeys/keyVault";
import {
  ValidatorKeyError,
  ValidatorKeyErrorCode,
} from "../validatorKeys/validatorKeyError";
import { resolveDialogText } from "./dialogText";

const MS_PER_MINUTE = 60_000;
/** The longest BIP-39 word has 8 letters; the rest is room for spaces. */
const MAX_ANSWER_LENGTH = 32;
const MAX_PASSWORD_LENGTH = 1024;
const OWNER_ONLY_FILE = 0o600;

const KEYSTORE_DIALOG = { title: "Choose a keystore", filterName: "JSON" };
const SLASHING_DIALOG = {
  title: "Choose a slashing protection file",
  filterName: "JSON",
};
const EXPORT_DIALOG = {
  title: "Export slashing protection",
  filterName: "JSON",
};

export interface ValidatorKeysIpcDeps {
  readonly vault: KeyVault;
  /** Null on a network that has no beacon chain yet. */
  readonly chainParams: () => ChainParams | null;
  readonly readSlashing: (
    record: ValidatorKeyRecord,
    params: ChainParams,
  ) => Promise<string>;
}

interface PendingImport {
  readonly keystoreJson: string | null;
  readonly slashingJson: string | null;
}

const NOTHING_PICKED: PendingImport = {
  keystoreJson: null,
  slashingJson: null,
};

function requireNoArguments(args: readonly unknown[]): void {
  if (args.length > 0) throw new TypeError("Expected no arguments");
}

function parseAnswers(args: readonly unknown[]): readonly string[] {
  const [answers] = args;
  const isValid =
    args.length === 1 &&
    Array.isArray(answers) &&
    answers.length === CHECK_WORD_COUNT &&
    answers.every(
      (word) => typeof word === "string" && word.length <= MAX_ANSWER_LENGTH,
    );
  if (!isValid) throw new TypeError("Expected the check words");
  return answers as string[];
}

function parseImportRequest(args: readonly unknown[]): ImportRequest {
  const [request] = args;
  const { password, isWithoutSlashingFile } = (request ?? {}) as Record<
    string,
    unknown
  >;
  if (
    args.length !== 1 ||
    typeof password !== "string" ||
    password.length === 0 ||
    password.length > MAX_PASSWORD_LENGTH ||
    typeof isWithoutSlashingFile !== "boolean"
  ) {
    throw new TypeError("Expected an import request");
  }
  return { password, isWithoutSlashingFile };
}

/** Only codes cross IPC; the log gets the error's kind, as a message may quote input. */
async function answer<T>(
  work: () => T | Promise<T>,
): Promise<ValidatorKeyResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (error instanceof ValidatorKeyError) {
      return { ok: false, code: error.code };
    }
    const { name, code } = error as NodeJS.ErrnoException;
    console.error("[validator:ipc] Command failed:", name, code ?? "");
    return { ok: false, code: ValidatorKeyErrorCode.UNKNOWN };
  }
}

async function pickFile(text: DialogText): Promise<string | null> {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: text.title,
    properties: ["openFile"],
    filters: [{ name: text.filterName, extensions: ["json"] }],
  });
  const [path] = filePaths;
  return canceled || path === undefined ? null : readImportFile(path);
}

function readSummary(deps: ValidatorKeysIpcDeps): ValidatorKeySummary {
  const params = deps.chainParams();
  const { store } = deps.vault;
  const record = readKeyRecord(store);
  return {
    key: record && {
      pubkey: record.pubkey,
      origin: record.origin,
      state: readKeyState(store, record.pubkey),
      passwordStorage: record.passwordStorage,
      slashingProtection: record.slashingProtection,
    },
    isSupported: params !== null,
    noSigningMinutes:
      params === null
        ? 0
        : Math.ceil(
            (NO_SIGNING_EPOCHS * epochLengthMs(params)) / MS_PER_MINUTE,
          ),
  };
}

function requireParams(deps: ValidatorKeysIpcDeps): ChainParams {
  const params = deps.chainParams();
  if (params !== null) return params;
  throw new ValidatorKeyError(
    ValidatorKeyErrorCode.UNSUPPORTED_NETWORK,
    "This network has no validators yet",
  );
}

/** @returns False when the user closed the dialog. */
async function exportSlashing(
  deps: ValidatorKeysIpcDeps,
  text: DialogText,
): Promise<boolean> {
  const record = readKeyRecord(deps.vault.store);
  if (record === null) {
    throw new ValidatorKeyError(
      ValidatorKeyErrorCode.NO_KEY,
      "This install has no validator key",
    );
  }
  const json = await deps.readSlashing(record, requireParams(deps));
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: text.title,
    defaultPath: "slashing_protection.json",
    filters: [{ name: text.filterName, extensions: ["json"] }],
  });
  if (canceled || !filePath) return false;
  await writeFile(filePath, json, { mode: OWNER_ONLY_FILE });
  return true;
}

function registerCreateHandlers(
  deps: ValidatorKeysIpcDeps,
  inOrder: typeof answer,
): () => void {
  const creation = createKeyCreation(deps.vault);
  ipcMain.handle(CHANNELS.CREATE_BEGIN, async (_, ...args: unknown[]) => {
    requireNoArguments(args);
    return inOrder(() => {
      requireParams(deps);
      return creation.begin();
    });
  });
  ipcMain.handle(CHANNELS.CREATE_CONFIRM, async (_, ...args: unknown[]) => {
    const answers = parseAnswers(args);
    return inOrder(() => creation.confirm(answers));
  });
  ipcMain.handle(CHANNELS.CREATE_CANCEL, () => answer(creation.cancel));
  return creation.cancel;
}

function registerImportHandlers(
  deps: ValidatorKeysIpcDeps,
  inOrder: typeof answer,
): () => void {
  let pending = NOTHING_PICKED;
  const drop = (): void => {
    pending = NOTHING_PICKED;
  };
  ipcMain.handle(CHANNELS.IMPORT_PICK_KEYSTORE, (_, text: unknown) =>
    answer(async () => {
      const json = await pickFile(resolveDialogText(text, KEYSTORE_DIALOG));
      if (json === null) return null;
      const pubkey = readKeystorePubkey(json);
      pending = { ...pending, keystoreJson: json };
      return pubkey;
    }),
  );
  ipcMain.handle(CHANNELS.IMPORT_PICK_SLASHING, (_, text: unknown) =>
    answer(async () => {
      const json = await pickFile(resolveDialogText(text, SLASHING_DIALOG));
      if (json === null) return false;
      pending = { ...pending, slashingJson: json };
      return true;
    }),
  );
  ipcMain.handle(CHANNELS.IMPORT_CANCEL, () => answer(drop));
  ipcMain.handle(CHANNELS.IMPORT, async (_, ...args: unknown[]) => {
    const { password, isWithoutSlashingFile } = parseImportRequest(args);
    return inOrder(async () => {
      const { keystoreJson, slashingJson } = pending;
      const isMissingFile = slashingJson === null && !isWithoutSlashingFile;
      if (keystoreJson === null || isMissingFile) {
        throw new ValidatorKeyError(
          ValidatorKeyErrorCode.INVALID_INPUT,
          "A file or its confirmation is missing",
        );
      }
      const pubkey = await importValidatorKey(deps.vault, requireParams(deps), {
        keystoreJson,
        password,
        slashingJson,
      });
      drop();
      return pubkey;
    });
  });
  return drop;
}

/**
 * Registers every validator key channel.
 * @param deps - The vault, the network and the slashing protection source.
 * @returns Drops a shown mnemonic and picked files; for the window's close.
 */
export function registerValidatorKeyHandlers(
  deps: ValidatorKeysIpcDeps,
): () => void {
  // One write at a time, so two commands never both see "no key yet" (N14).
  let last: Promise<unknown> = Promise.resolve();
  const inOrder: typeof answer = (work) => {
    const result = last.then(() => answer(work));
    last = result;
    return result;
  };
  const dropCreation = registerCreateHandlers(deps, inOrder);
  const dropImport = registerImportHandlers(deps, inOrder);
  ipcMain.handle(CHANNELS.GET_SUMMARY, async (_, ...args: unknown[]) => {
    requireNoArguments(args);
    return answer(() => readSummary(deps));
  });
  ipcMain.handle(CHANNELS.EXPORT_SLASHING, (_, text: unknown) =>
    answer(() => exportSlashing(deps, resolveDialogText(text, EXPORT_DIALOG))),
  );
  return () => {
    dropCreation();
    dropImport();
  };
}
