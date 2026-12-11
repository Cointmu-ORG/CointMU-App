import { NodeMode } from "../../bridge/types";

export { NodeMode };

/** The stored setting; settingRules checks writes to it. */
export const NODE_MODE_KEY = "node.mode";

let mode: NodeMode = NodeMode.LIGHT;

/** @returns Whether the value is a node mode. */
export function isNodeMode(value: unknown): value is NodeMode {
  return Object.values<unknown>(NodeMode).includes(value);
}

/**
 * Reads `node.mode` once at launch; anything but a node mode gives light.
 * The live switch between modes comes with the Node mode setting (phase 10c).
 * @param store - The settings store.
 */
export function loadNodeMode(store: { get: (key: string) => unknown }): void {
  const stored = store.get(NODE_MODE_KEY);
  mode = isNodeMode(stored) ? stored : NodeMode.LIGHT;
}

/** @returns How this run reaches the chain. */
export function getNodeMode(): NodeMode {
  return mode;
}
