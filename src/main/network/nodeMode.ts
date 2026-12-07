import { NodeMode } from "../../bridge/types";

export { NodeMode };

/** @returns How this run reaches the chain. */
export function getNodeMode(): NodeMode {
  // shortcut: always light until full mode lands in phase 10
  return NodeMode.LIGHT;
}
