/**
 * The red dot on the tray icon while the validator is blocked (phase 14 L11),
 * drawn on the icon's bitmap at runtime: no extra icon file.
 */

const BYTES_PER_PIXEL = 4;
/** The dot's diameter as a share of the icon. */
const DOT_SHARE = 0.4;
/** nativeImage bitmaps are BGRA on every desktop platform Electron supports. */
const RED_BGRA: readonly number[] = [0, 0, 255, 255];

/**
 * @param bitmap - A square BGRA bitmap (nativeImage.toBitmap()).
 * @param sizePx - Its width and height.
 * @returns A copy with a red dot in the bottom right corner.
 * @throws When the bitmap does not have sizePx² pixels.
 */
export function paintBadge(bitmap: Buffer, sizePx: number): Buffer {
  if (bitmap.length !== sizePx * sizePx * BYTES_PER_PIXEL) {
    throw new Error(`Tray bitmap is not ${sizePx}x${sizePx}`);
  }
  const painted = Buffer.from(bitmap);
  const radius = (sizePx * DOT_SHARE) / 2;
  const center = sizePx - radius;
  for (let y = 0; y < sizePx; y++) {
    for (let x = 0; x < sizePx; x++) {
      const dx = x + 0.5 - center;
      const dy = y + 0.5 - center;
      if (dx * dx + dy * dy > radius * radius) continue;
      painted.set(RED_BGRA, (y * sizePx + x) * BYTES_PER_PIXEL);
    }
  }
  return painted;
}
