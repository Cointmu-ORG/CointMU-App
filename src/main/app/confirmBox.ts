import { BrowserWindow, dialog } from "electron";

const CONFIRM_BUTTON = 0;
const CANCEL_BUTTON = 1;

export interface ConfirmBoxText {
  readonly title: string;
  readonly message: string;
  /** Lines of the detail text. */
  readonly detail: readonly string[];
  readonly confirm: string;
  readonly cancel: string;
}

/**
 * A native question before something that cannot be undone (design 7.1).
 * Enter and Escape cancel.
 * @param text - Labels from the shell text, facts only from main.
 * @returns Whether the user confirmed.
 */
export async function confirmBox(text: ConfirmBoxText): Promise<boolean> {
  const options: Electron.MessageBoxOptions = {
    type: "warning",
    title: text.title,
    message: text.message,
    detail: text.detail.join("\n"),
    buttons: [text.confirm, text.cancel],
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
  return response === CONFIRM_BUTTON;
}
