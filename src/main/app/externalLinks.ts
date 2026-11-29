import {
  shell,
  type HandlerDetails,
  type WindowOpenHandlerResponse,
} from "electron";

// Every page the renderer opens: About's links (renderer links.constant.ts)
// and the release pages. The app has no external block explorer.
const ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  "github.com",
  "docs.cointmu.net",
]);

/**
 * @param url - A URL the renderer asked to open.
 * @returns Whether it is https on an allowed host, with no credentials or
 *   port. Every other scheme (file:, javascript:, smb:, http: ...) is refused.
 */
export function isAllowedExternalUrl(url: string): boolean {
  const parsed = URL.parse(url);
  return (
    parsed !== null &&
    parsed.protocol === "https:" &&
    parsed.username === "" &&
    parsed.password === "" &&
    // host includes any port, so github.com:8443 is not allowed.
    ALLOWED_HOSTS.has(parsed.host)
  );
}

/**
 * Hands an allowed link to the browser; logs and drops anything else.
 * @param url - A URL the renderer asked to open or navigate to.
 */
export function openAllowedExternalUrl(url: string): void {
  if (!isAllowedExternalUrl(url)) {
    console.warn(`[window] Refusing to open ${url}: not an allowed https link`);
    return;
  }
  shell.openExternal(url).catch((err: unknown) => {
    console.error(`[window] Could not open ${url}:`, err);
  });
}

/**
 * The main window's window-open handler: never opens an Electron window, and
 * hands only allowed links to the browser.
 * @param details - The window.open request.
 * @returns Always deny.
 */
export function openExternalLink({
  url,
}: HandlerDetails): WindowOpenHandlerResponse {
  openAllowedExternalUrl(url);
  return { action: "deny" };
}
