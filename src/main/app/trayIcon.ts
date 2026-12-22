/** The tray's icon, with the validator's dot (phase 15 O5). */
import { nativeImage } from "electron";
import { join } from "node:path";
import { paintBadge, type BadgeColor } from "./trayBadge";

const TRAY_ICON_SIZE_PX = process.platform === "win32" ? 16 : 32;

/**
 * @param badge - The dot's color; null for the plain icon.
 * @returns The icon.
 */
export function trayIcon(badge: BadgeColor | null): Electron.NativeImage {
  const file = process.platform === "win32" ? "icon.ico" : "icon.png";
  const icon = nativeImage
    .createFromPath(join(__dirname, "../../resources", file))
    .resize({ width: TRAY_ICON_SIZE_PX, height: TRAY_ICON_SIZE_PX });
  const size = icon.getSize();
  if (badge === null || size.width !== size.height) return icon;
  return nativeImage.createFromBitmap(
    paintBadge(icon.toBitmap(), size.width, badge),
    size,
  );
}
