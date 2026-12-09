import { describe, expect, it } from "vitest";
import {
  appImageMountDir,
  envWithoutMount,
  nodeClientEnv,
} from "./appImageEnv";

const MOUNT = "/tmp/.mount_CointMabc";
const APPIMAGE_ENV = { APPIMAGE: "/home/u/CointMU.AppImage", APPDIR: MOUNT };

describe("appImageMountDir", () => {
  it("returns the mount when the resources lie inside APPDIR", () => {
    expect(appImageMountDir(APPIMAGE_ENV, `${MOUNT}/resources`, "linux")).toBe(
      MOUNT,
    );
  });

  it("ignores APPIMAGE/APPDIR inherited by a .deb started from an AppImage", () => {
    expect(
      appImageMountDir(APPIMAGE_ENV, "/opt/CointMU/resources", "linux"),
    ).toBeNull();
  });

  it("does not treat a sibling folder sharing the prefix as inside", () => {
    expect(
      appImageMountDir(APPIMAGE_ENV, `${MOUNT}d/resources`, "linux"),
    ).toBeNull();
  });

  it.each([
    ["no APPIMAGE", { APPDIR: MOUNT }, "linux"],
    ["no APPDIR", { APPIMAGE: APPIMAGE_ENV.APPIMAGE }, "linux"],
    ["not Linux", APPIMAGE_ENV, "darwin"],
  ] as const)("returns null with %s", (_label, env, platform) => {
    expect(appImageMountDir(env, `${MOUNT}/resources`, platform)).toBeNull();
  });
});

describe("envWithoutMount", () => {
  it("drops the mount's folders from PATH and LD_LIBRARY_PATH only", () => {
    const env = {
      PATH: `${MOUNT}:${MOUNT}/usr/sbin:/usr/bin:/bin`,
      LD_LIBRARY_PATH: `${MOUNT}/usr/lib:/opt/lib`,
      XDG_DATA_DIRS: `${MOUNT}/usr/share`,
      HOME: "/home/u",
    };
    expect(envWithoutMount(env, MOUNT)).toEqual({
      PATH: "/usr/bin:/bin",
      LD_LIBRARY_PATH: "/opt/lib",
      XDG_DATA_DIRS: `${MOUNT}/usr/share`,
      HOME: "/home/u",
    });
  });

  it("removes a variable that only named the mount", () => {
    const result = envWithoutMount(
      { LD_LIBRARY_PATH: `${MOUNT}/usr/lib`, PATH: "/bin" },
      MOUNT,
    );
    expect(result).toEqual({ PATH: "/bin" });
  });

  it("does not change the caller's object", () => {
    const env = { PATH: `${MOUNT}:/bin` };
    envWithoutMount(env, MOUNT);
    expect(env.PATH).toBe(`${MOUNT}:/bin`);
  });
});

describe("nodeClientEnv", () => {
  it("strips the mount when the app runs from an AppImage", () => {
    const env = { ...APPIMAGE_ENV, PATH: `${MOUNT}/usr/bin:/bin` };

    expect(nodeClientEnv(env, `${MOUNT}/resources`, "linux").PATH).toBe("/bin");
  });

  it("passes the environment on unchanged elsewhere", () => {
    const env = { PATH: "/usr/bin:/bin" };

    expect(nodeClientEnv(env, "/opt/CointMU/resources", "linux")).toBe(env);
  });
});
