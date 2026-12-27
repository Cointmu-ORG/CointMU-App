import type { ShellText } from "../../bridge/types";

const MAX_TEXT_LENGTH = 400;

/** English, used until the renderer sends the user's language. */
const DEFAULT_SHELL_TEXT: ShellText = {
  trayOpen: "Open CointMU",
  trayQuit: "Quit",
  traySyncing: "Syncing {{percent}}%",
  trayWaiting: "Getting ready to sync",
  traySynced: "Synced",
  trayOffline: "Node offline",
  trayPeers: "Peers: {{count}}",
  quitConfirmTitle: "Quit CointMU",
  quitConfirmMessage: "Quit while the node is syncing?",
  quitConfirmDetail:
    "Syncing stops until you open CointMU again. The node shuts down cleanly first.",
  quitConfirmQuit: "Quit",
  quitConfirmCancel: "Cancel",
  quitConfirmNeverAsk: "Don't ask again",
  quitValidatorMessage:
    "Quitting stops your validator. It will miss duties until you open CointMU again.",
  quitValidatorDetail:
    "After the next start it also waits about 2 epochs before it attests again.",
  trayStopWaiting: "Node is repairing data; waiting to stop safely",
  fullDownloadTitle: "Full node mode",
  fullDownloadMessage: "Download the node software?",
  fullDownloadDetail:
    "Full node mode runs geth and Nimbus on this computer. They are downloaded first: about {{size}}.",
  fullDownloadConfirm: "Download",
  fullDownloadCancel: "Cancel",
  depositTitle: "Validator deposit",
  depositMessage: "Send the validator deposit?",
  depositDetail:
    "This cannot be undone. The stake stays locked until the validator exits and the network pays it back.",
  depositWithdrawal: "Withdrawals go to",
  depositKey: "Validator key",
  depositConfirm: "Send deposit",
  depositCancel: "Cancel",
  exitTitle: "Validator exit",
  exitMessage: "Exit this validator for good?",
  exitDetail:
    "This cannot be undone, and this key can never validate again. Keep the validator running until the exit is complete. The network then pays the balance to the withdrawal address.",
  exitIndex: "Validator",
  exitFee: "Fee to the network",
  exitConfirm: "Exit validator",
  trayValidatorNone: "Validator: not running",
  trayValidatorWaitingForSync: "Validator: waiting for the node to sync",
  trayValidatorDoppelganger: "Validator: checking the network first",
  trayValidatorActive: "Validator: active",
  trayValidatorHeld: "Validator: on hold",
  trayValidatorBlocked: "Validator: blocked, it runs somewhere else",
  trayValidatorMovedOut: "Validator: moved out",
  trayValidatorExited: "Validator: exited",
};

let current: ShellText = DEFAULT_SHELL_TEXT;
const listeners = new Set<() => void>();

/**
 * Validates a renderer payload: every key of ShellText, each a short string.
 * @param value - The payload.
 * @returns The text, or null when anything is missing or malformed.
 */
export function parseShellText(value: unknown): ShellText | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_SHELL_TEXT)) {
    const text = record[key];
    if (typeof text !== "string" || text.length > MAX_TEXT_LENGTH) return null;
  }
  const picked = Object.fromEntries(
    Object.keys(DEFAULT_SHELL_TEXT).map((key) => [key, record[key]]),
  );
  return picked as unknown as ShellText;
}

/** @returns The shell text in the user's language (English until it arrives). */
export function getShellText(): ShellText {
  return current;
}

/**
 * Stores new text and tells the listeners (the tray rebuilds its menu).
 * @param text - Validated text.
 */
export function setShellText(text: ShellText): void {
  current = text;
  listeners.forEach((listener) => listener());
}

/**
 * @param listener - Called after every text change.
 * @returns Removes the listener.
 */
export function onShellTextChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Fills `{{name}}` placeholders.
 * @param template - Text with placeholders.
 * @param values - Values by name.
 * @returns The filled text; unknown placeholders stay as they are.
 */
export function fillText(
  template: string,
  values: Readonly<Record<string, string | number>>,
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match,
  );
}
