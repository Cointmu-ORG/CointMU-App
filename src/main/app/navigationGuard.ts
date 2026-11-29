import type { WebContents } from "electron";
import { openAllowedExternalUrl } from "./externalLinks";

/**
 * @param url - Where the window is about to go.
 * @param appUrl - The app's URL: the dev server's in dev, the renderer
 *   index.html's file:// URL when packaged.
 * @returns Whether url is the app itself: the dev server's origin, or
 *   exactly that index.html (any query or hash).
 */
export function isAppUrl(url: string, appUrl: string): boolean {
  const target = URL.parse(url);
  const app = URL.parse(appUrl);
  if (!target || !app) return false;
  // file:// URLs all share the opaque origin "null", so compare the file.
  if (app.protocol === "file:") {
    return (
      target.protocol === "file:" &&
      target.host === app.host &&
      target.pathname === app.pathname
    );
  }
  return target.origin === app.origin;
}

/**
 * Keeps the main window on the app: a navigation or redirect anywhere else is
 * cancelled, and an allowed link goes to the browser instead (the same path
 * as window.open). Views switch through React state and history/hash changes
 * stay in the document, so the app's own navigation never reaches this.
 * <webview> is refused too; the app has none.
 * The app's URL is the one Chromium holds after the first main-frame load:
 * on Windows it can differ from loadingUrl (drive letter case, escaping).
 * It is taken only once, from the load main started, so no later
 * navigation can change what counts as the app.
 * @param contents - The main window's webContents.
 * @param loadingUrl - The URL main loads; the app's URL until that load
 *   commits.
 */
export function guardNavigation(
  contents: WebContents,
  loadingUrl: string,
): void {
  let appUrl = loadingUrl;
  contents.once("did-navigate", () => {
    appUrl = contents.getURL();
  });
  const keepOnApp = (event: Electron.Event<{ url: string }>): void => {
    if (isAppUrl(event.url, appUrl)) return;
    event.preventDefault();
    openAllowedExternalUrl(event.url);
  };
  contents.on("will-navigate", keepOnApp);
  contents.on("will-redirect", keepOnApp);
  contents.on("will-attach-webview", (event) => {
    console.warn("[window] Refusing to attach a <webview>");
    event.preventDefault();
  });
}
