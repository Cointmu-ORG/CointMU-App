import type { App } from "electron";

/**
 * Listens to "close", not "closed": with the tray shown, closing only hides
 * the window. On macOS the dock opens a new one, so every window is covered.
 * @param app - Electron's app; call this before the first window is created.
 * @param listener - Runs whenever a window is asked to close.
 */
export function onEveryWindowClose(
  app: Pick<App, "on">,
  listener: () => void,
): void {
  app.on("browser-window-created", (_, window) => {
    window.on("close", () => listener());
  });
}
