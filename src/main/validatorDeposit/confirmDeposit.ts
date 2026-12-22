import { BrowserWindow, dialog } from "electron";
import {
  DEPOSIT_CMU,
  type PreparedDeposit,
} from "../../bridge/validator-deposit";
import { getShellText } from "../app/shellText";

const DEPOSIT_BUTTON = 0;
const CANCEL_BUTTON = 1;

/**
 * The main-process confirmation before a deposit (design 7.1). The labels
 * come from the locale text, the facts only from main, so a compromised
 * renderer cannot hide what is sent.
 * @param deposit - The prepared deposit the wallet signed.
 * @returns Whether the user confirmed.
 */
export async function confirmDeposit(
  deposit: PreparedDeposit,
): Promise<boolean> {
  const text = getShellText();
  const { transaction, pubkey, withdrawalAddress, kind } = deposit;
  const options: Electron.MessageBoxOptions = {
    type: "warning",
    title: text.depositTitle,
    message: text.depositMessage,
    detail: [
      text.depositDetail,
      "",
      `${DEPOSIT_CMU} CMU → ${transaction.to}`,
      `${text.depositWithdrawal}: ${withdrawalAddress} (${kind})`,
      `${text.depositKey}: ${pubkey}`,
    ].join("\n"),
    buttons: [text.depositConfirm, text.depositCancel],
    defaultId: CANCEL_BUTTON,
    cancelId: CANCEL_BUTTON,
    noLink: true,
  };
  const parent = BrowserWindow.getAllWindows().find(
    (win) => !win.isDestroyed() && win.isVisible(),
  );
  const { response } = parent
    ? await dialog.showMessageBox(parent, options)
    : await dialog.showMessageBox(options);
  return response === DEPOSIT_BUTTON;
}
