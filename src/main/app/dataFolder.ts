import { join } from "path";
import { nodeRoot, resolveDataDir } from "../geth/process/networkConfig";
import { NodeMode, getNodeMode } from "../network/nodeMode";

/** The folder Settings shows and opens, and the one whose size it shows. */
export interface SettingsDataFolder {
  readonly folder: string;
  readonly sizedFolder: string;
}

/**
 * R16: full mode keeps geth, Nimbus and the binaries under `<userData>/node`,
 * so Settings shows that folder and its whole size; light mode keeps the
 * geth datadir and its chain database.
 * @returns The folder for the mode the app runs in now.
 */
export function settingsDataFolder(): SettingsDataFolder {
  if (getNodeMode() === NodeMode.FULL) {
    const root = nodeRoot();
    return { folder: root, sizedFolder: root };
  }
  const folder = resolveDataDir();
  return { folder, sizedFolder: join(folder, "geth", "chaindata") };
}
