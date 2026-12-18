import type { JSX } from "react";
import { CustomTitleBar } from "./custom-title-bar.component";

/**
 * Top of the app shell: the frameless title bar. 1.11 runs no local node, so
 * the node recovery and sync stall banners are gone.
 * @returns The title bar.
 */
export function AppHeader(): JSX.Element {
  return <CustomTitleBar />;
}
