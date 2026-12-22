import { describe, expect, it } from "vitest";
import { paintBadge } from "./trayBadge";

const SIZE_PX = 32;
const BYTES_PER_PIXEL = 4;
const WHITE = [255, 255, 255, 255];
/** BGRA, the order of nativeImage bitmaps. */
const RED = [0, 0, 255, 255];

function whiteIcon(): Buffer {
  return Buffer.from(
    Array.from({ length: SIZE_PX * SIZE_PX }, () => WHITE).flat(),
  );
}

function pixel(bitmap: Buffer, x: number, y: number): number[] {
  const at = (y * SIZE_PX + x) * BYTES_PER_PIXEL;
  return [...bitmap.subarray(at, at + BYTES_PER_PIXEL)];
}

describe("paintBadge", () => {
  it("paints a red dot in the bottom right corner only", () => {
    const painted = paintBadge(whiteIcon(), SIZE_PX);

    expect(pixel(painted, SIZE_PX - 6, SIZE_PX - 6)).toEqual(RED);
    expect(pixel(painted, 0, 0)).toEqual(WHITE);
    expect(pixel(painted, SIZE_PX - 1, 0)).toEqual(WHITE);
    expect(pixel(painted, 0, SIZE_PX - 1)).toEqual(WHITE);
    expect(pixel(painted, SIZE_PX / 2, SIZE_PX / 2)).toEqual(WHITE);
  });

  it("leaves the icon it was given unchanged", () => {
    const icon = whiteIcon();

    paintBadge(icon, SIZE_PX);

    expect(pixel(icon, SIZE_PX - 6, SIZE_PX - 6)).toEqual(WHITE);
  });

  it("refuses a bitmap of the wrong size", () => {
    expect(() => paintBadge(Buffer.alloc(8), SIZE_PX)).toThrow(/bitmap/);
  });
});
