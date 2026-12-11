import { NetworkConfigError } from "../network/networkConfigError";

/** "enr:" and the record in base64url (EIP-778), the form boot_enr.yaml uses. */
const ENR_PATTERN = /^enr:[A-Za-z0-9_-]+$/;
const LIST_ITEM = /^-\s*/;
const QUOTES = /^["']|["']$/g;
const BUILD_SEPARATOR = /[\s,]+/;
const COMMENT = "#";

function checkedEnr(value: string, source: string): string {
  if (!ENR_PATTERN.test(value)) {
    throw new NetworkConfigError(`${source} holds an entry that is not an ENR`);
  }
  return value;
}

/**
 * Reads a boot_enr.yaml: a YAML list of ENRs, one per line, plain or quoted.
 * @param text - The file's content; empty means no ENR.
 * @returns The ENRs in file order.
 * @throws {NetworkConfigError} When an entry is not an ENR.
 */
export function parseBootEnrs(text: string): readonly string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith(COMMENT))
    .map((line) =>
      checkedEnr(
        line.replace(LIST_ITEM, "").replace(QUOTES, ""),
        "boot_enr.yaml",
      ),
    );
}

/**
 * The ENRs Nimbus bootstraps from: the profile's pinned boot_enr.yaml, then
 * the build's MAIN_VITE_BOOTNODE_ENR list (the app ships none, like #229's
 * enodes).
 * @param bootEnrYaml - The profile's boot_enr.yaml content.
 * @param buildValue - MAIN_VITE_BOOTNODE_ENR, comma or space separated.
 * @returns The ENRs without duplicates; empty means Nimbus must not start.
 * @throws {NetworkConfigError} When an entry of either source is not an ENR.
 */
export function nimbusBootstrapEnrs(
  bootEnrYaml: string,
  buildValue: string | undefined,
): readonly string[] {
  const fromBuild = (buildValue ?? "")
    .split(BUILD_SEPARATOR)
    .filter(Boolean)
    .map((value) => checkedEnr(value, "MAIN_VITE_BOOTNODE_ENR"));
  return [...new Set([...parseBootEnrs(bootEnrYaml), ...fromBuild])];
}
