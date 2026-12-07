/** Light: gateways only, no local node. Full: local geth and Nimbus (design 2). */
export const NodeMode = { LIGHT: "light", FULL: "full" } as const;
export type NodeMode = (typeof NodeMode)[keyof typeof NodeMode];

/** @returns How this run reaches the chain. */
export function getNodeMode(): NodeMode {
  // shortcut: always light until full mode lands in phase 10
  return NodeMode.LIGHT;
}
