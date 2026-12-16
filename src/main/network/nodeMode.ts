import { NodeMode } from "../../bridge/types";

export { NodeMode };

/** The stored setting; settingRules checks writes to it. */
export const NODE_MODE_KEY = "node.mode";

let mode: NodeMode = NodeMode.LIGHT;
const listeners = new Set<(mode: NodeMode) => void>();

/** @returns Whether the value is a node mode. */
export function isNodeMode(value: unknown): value is NodeMode {
  return Object.values<unknown>(NodeMode).includes(value);
}

/**
 * Reads `node.mode` once at launch; anything but a node mode gives light.
 * The live switch (nodeModeSwitch.ts) changes it with setNodeMode.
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

/**
 * Changes how this run reaches the chain; listeners hear each real change.
 * @param next - The new runtime mode.
 */
export function setNodeMode(next: NodeMode): void {
  if (next === mode) return;
  mode = next;
  listeners.forEach((listener) => listener(next));
}

/**
 * @param listener - Called with the new mode after each change.
 * @returns Removes the listener.
 */
export function onNodeModeChange(
  listener: (mode: NodeMode) => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
