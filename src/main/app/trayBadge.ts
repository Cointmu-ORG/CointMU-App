/**
 * The dot on the tray icon that shows the validator's state (phase 14 L11,
 * phase 15 O5), drawn on the icon's bitmap at runtime: no extra icon file.
 */
import { ValidatorRunState } from "../../bridge/validator-keys";

const BYTES_PER_PIXEL = 4;
/** The dot's diameter as a share of the icon. */
const DOT_SHARE = 0.4;

export const BadgeColor = {
  GREEN: "green",
  AMBER: "amber",
  RED: "red",
} as const;
export type BadgeColor = (typeof BadgeColor)[keyof typeof BadgeColor];

/** nativeImage bitmaps are BGRA on every desktop platform Electron supports. */
const BGRA: Readonly<Record<BadgeColor, readonly number[]>> = {
  [BadgeColor.GREEN]: [94, 197, 34, 255],
  [BadgeColor.AMBER]: [11, 158, 245, 255],
  [BadgeColor.RED]: [0, 0, 255, 255],
};

const STATE_COLORS: Readonly<Record<ValidatorRunState, BadgeColor | null>> = {
  [ValidatorRunState.NONE]: null,
  [ValidatorRunState.WAITING_FOR_SYNC]: BadgeColor.AMBER,
  [ValidatorRunState.DOPPELGANGER]: BadgeColor.AMBER,
  [ValidatorRunState.ACTIVE]: BadgeColor.GREEN,
  [ValidatorRunState.HELD]: BadgeColor.AMBER,
  [ValidatorRunState.BLOCKED]: BadgeColor.RED,
  [ValidatorRunState.MOVED_OUT]: null,
  [ValidatorRunState.EXITED]: null,
};

/**
 * @param state - The validator's run state; null when there is no key.
 * @returns The dot's color; null for no dot.
 */
export function badgeColorOf(
  state: ValidatorRunState | null,
): BadgeColor | null {
  return state === null ? null : STATE_COLORS[state];
}

/**
 * @param bitmap - A square BGRA bitmap (nativeImage.toBitmap()).
 * @param sizePx - Its width and height.
 * @param color - The dot's color.
 * @returns A copy with the dot in the bottom right corner.
 * @throws When the bitmap does not have sizePx² pixels.
 */
export function paintBadge(
  bitmap: Buffer,
  sizePx: number,
  color: BadgeColor,
): Buffer {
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
      painted.set(BGRA[color], (y * sizePx + x) * BYTES_PER_PIXEL);
    }
  }
  return painted;
}
