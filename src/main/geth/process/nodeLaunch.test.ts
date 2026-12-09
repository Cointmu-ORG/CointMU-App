import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: {
    getPath: () => "/user-data",
    getAppPath: () => "/app",
    isPackaged: false,
  },
}));
vi.mock("../../nodeBinaries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../nodeBinaries")>()),
  verifyNodeBinary: vi.fn(),
}));

import {
  NodeBinaryError,
  NodeBinaryErrorCode,
  verifyNodeBinary,
} from "../../nodeBinaries";
import { resolveNodeLaunch, resolveSupervisorPath } from "./nodeLaunch";

const verify = vi.mocked(verifyNodeBinary);

beforeEach(() => {
  verify.mockReset();
});

describe("resolveNodeLaunch", () => {
  it.each(["geth", "nimbus"] as const)(
    "verifies the pinned %s in <userData>/node/bin before every spawn",
    async (client) => {
      verify.mockResolvedValue(`/user-data/node/bin/${client}-x/${client}`);

      const launch = await resolveNodeLaunch(client);

      expect(verify).toHaveBeenCalledWith(
        client,
        join("/user-data", "node", "bin"),
      );
      expect(launch?.binaryPath).toBe(
        `/user-data/node/bin/${client}-x/${client}`,
      );
    },
  );

  it.each([
    NodeBinaryErrorCode.NOT_INSTALLED,
    NodeBinaryErrorCode.VERIFICATION_FAILED,
  ])("returns null (no spawn) on %s", async (code) => {
    verify.mockRejectedValue(new NodeBinaryError(code, "test"));

    expect(await resolveNodeLaunch("geth")).toBeNull();
  });

  it("rethrows anything that is not a binary check failure", async () => {
    verify.mockRejectedValue(new Error("EACCES"));

    await expect(resolveNodeLaunch("geth")).rejects.toThrow("EACCES");
  });
});

describe("resolveSupervisorPath", () => {
  it("is resources/bin/win/node-supervisor.exe, not next to the cached geth", () => {
    expect(resolveSupervisorPath()).toBe(
      join("/app", "resources", "bin", "win", "node-supervisor.exe"),
    );
  });
});
