/**
 * Move out (phase 14 L12): the renderer sends the new keystore password and
 * the dialog text; main picks the folder, talks to Nimbus and writes files.
 */
import { dialog, ipcMain } from "electron";
import { VALIDATOR_MOVE_CHANNELS as CHANNELS } from "../../bridge/ipc-channels";
import type { ChainParams } from "../network/networkProfiles";
import type { KeymanagerClient } from "../nimbus/keymanagerClient";
import type { KeyVault } from "../validatorKeys/keyVault";
import type { MoveOutDeps } from "../validatorKeys/moveOut";
import type { SlashingExportDeps } from "../validatorKeys/slashingExport";
import {
  ValidatorKeyError,
  ValidatorKeyErrorCode,
} from "../validatorKeys/validatorKeyError";
import { resolveDialogText } from "./dialogText";
import { answer } from "./validatorAnswer";

const MAX_PASSWORD_LENGTH = 1024;
const FOLDER_DIALOG = { title: "Choose a folder for the key", filterName: "" };

export interface ValidatorMoveOutIpcDeps {
  readonly vault: KeyVault;
  /** Null on a network that has no beacon chain yet. */
  readonly chainParams: () => ChainParams | null;
  /** The local keymanager while full mode runs, else null. */
  readonly keymanager: () => KeymanagerClient | null;
  readonly isStarting: () => boolean;
  readonly slashingDeps: (params: ChainParams) => SlashingExportDeps;
  readonly moveOut: (deps: MoveOutDeps, password: string) => Promise<boolean>;
}

function parseRequest(args: readonly unknown[]): {
  password: string;
  dialogText: unknown;
} {
  const [request] = args;
  const fields =
    typeof request === "object" && request !== null
      ? (request as Record<string, unknown>)
      : {};
  const { password } = fields;
  if (
    args.length !== 1 ||
    typeof password !== "string" ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    throw new TypeError("validator:move-out expects { password, dialogText }");
  }
  return { password, dialogText: fields.dialogText };
}

async function pickFolder(text: unknown): Promise<string | null> {
  const { title } = resolveDialogText(text, FOLDER_DIALOG);
  const picked = await dialog.showOpenDialog({
    title,
    properties: ["openDirectory", "createDirectory"],
  });
  return picked.canceled ? null : (picked.filePaths[0] ?? null);
}

/** @param deps - See ValidatorMoveOutIpcDeps. */
export function registerValidatorMoveOutHandlers(
  deps: ValidatorMoveOutIpcDeps,
): void {
  ipcMain.handle(CHANNELS.MOVE_OUT, async (_, ...args: unknown[]) => {
    const { password, dialogText } = parseRequest(args);
    return answer(() => {
      const params = deps.chainParams();
      if (params === null) {
        throw new ValidatorKeyError(
          ValidatorKeyErrorCode.UNSUPPORTED_NETWORK,
          "This network has no validators yet",
        );
      }
      return deps.moveOut(
        {
          vault: deps.vault,
          slashing: deps.slashingDeps(params),
          api: deps.keymanager(),
          isStarting: deps.isStarting,
          pickFolder: () => pickFolder(dialogText),
        },
        password,
      );
    });
  });
}
