/**
 * A tiny structural schema for beacon API responses: "string" and "boolean"
 * match those primitives, a one-item tuple matches an array whose every item
 * matches it, and an object matches a record holding every listed key. Keys
 * not listed are allowed, so a newer beacon node still passes.
 */
export type Shape =
  "string" | "boolean" | readonly [Shape] | { readonly [key: string]: Shape };

/**
 * @param value - Anything.
 * @returns True for a non-null, non-array object.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * @param value - A parsed JSON value.
 * @param shape - The shape it must have.
 * @returns True when value matches shape all the way down.
 */
export function matchesShape(value: unknown, shape: Shape): boolean {
  if (shape === "string" || shape === "boolean") {
    return typeof value === shape;
  }
  if (Array.isArray(shape)) {
    const [itemShape] = shape as readonly [Shape];
    return (
      Array.isArray(value) &&
      value.every((item) => matchesShape(item, itemShape))
    );
  }
  if (!isRecord(value)) return false;
  return Object.entries(shape).every(([key, fieldShape]) =>
    matchesShape(value[key], fieldShape),
  );
}
