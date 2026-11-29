import {
  app,
  type BrowserWindow,
  type Input,
  type WebContents,
} from "electron";

const isCommand = (input: Input): boolean => input.control || input.meta;

/**
 * Reload (Ctrl/Cmd+R, with or without Shift, and F5) and DevTools
 * (Ctrl+Shift+I, Alt+Cmd+I). A packaged wallet must not be reloaded or
 * inspected, so it allows neither.
 */
function isDevOnlyShortcut(input: Input): boolean {
  const isReload =
    (input.code === "KeyR" && isCommand(input)) || input.code === "F5";
  const isDevTools =
    input.code === "KeyI" &&
    ((input.alt && input.meta) || (input.control && input.shift));
  return isReload || isDevTools;
}

/** Ctrl/Cmd+Minus and Ctrl/Cmd+Shift+Equal; zoom is set in Settings instead. */
function isZoomShortcut(input: Input): boolean {
  return (
    isCommand(input) &&
    (input.code === "Minus" || (input.code === "Equal" && input.shift))
  );
}

function toggleDevTools(webContents: WebContents): void {
  if (webContents.isDevToolsOpened()) {
    webContents.closeDevTools();
  } else {
    webContents.openDevTools({ mode: "undocked" });
  }
}

/**
 * Blocks reload and DevTools keys in a packaged build, lets F12 toggle
 * DevTools when unpackaged, and blocks the zoom keys in both.
 * @param window - A newly created window.
 */
export function guardWindowShortcuts(window: BrowserWindow): void {
  const { webContents } = window;
  webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    if (app.isPackaged && isDevOnlyShortcut(input)) event.preventDefault();
    if (!app.isPackaged && input.code === "F12") toggleDevTools(webContents);
    if (isZoomShortcut(input)) event.preventDefault();
  });
}
