/**
 * Chain-data actions never touch the validator data (issue #204, phase 14
 * L15): the keystores, their secrets, hold/ and the slashing protection
 * database, which Nimbus keeps in validators/.
 */
import { isAbsolute, join, relative, resolve } from "node:path";

const VALIDATOR_DATA_DIRS: readonly (readonly string[])[] = [
  ["nimbus", "validators"],
  ["nimbus", "secrets"],
  ["hold"],
];

export class ValidatorDataPathError extends Error {
  constructor(path: string) {
    super(`Refusing a chain data action on the validator data: ${path}`);
    this.name = "ValidatorDataPathError";
  }
}

/** @returns True when `inner` is `outer` or inside it. */
function isWithin(outer: string, inner: string): boolean {
  const path = relative(outer, inner);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

/**
 * @param path - A folder a chain-data action would write or delete.
 * @param nodeRoot - The node root, `<userData>/node`.
 * @returns True when the path is, is inside, or holds validator data.
 */
export function overlapsValidatorData(path: string, nodeRoot: string): boolean {
  const target = resolve(path);
  return VALIDATOR_DATA_DIRS.some((parts) => {
    const dir = resolve(join(nodeRoot, ...parts));
    return isWithin(dir, target) || isWithin(target, dir);
  });
}

/** @throws {ValidatorDataPathError} See overlapsValidatorData. */
export function assertOutsideValidatorData(
  path: string,
  nodeRoot: string,
): void {
  if (overlapsValidatorData(path, nodeRoot)) {
    throw new ValidatorDataPathError(path);
  }
}
