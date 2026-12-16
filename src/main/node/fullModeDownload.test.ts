import { describe, expect, it } from "vitest";
import {
  NodeBinaryError,
  NodeBinaryErrorCode,
  type NodeClient,
} from "../nodeBinaries";
import { formatDownloadSize, missingDownloadBytes } from "./fullModeDownload";

const SIZES: Record<NodeClient, number> = {
  geth: 60_000_000,
  nimbus: 40_000_000,
};

function verifyWith(missing: readonly NodeClient[]) {
  return async (client: NodeClient): Promise<string> => {
    if (missing.includes(client)) {
      throw new NodeBinaryError(NodeBinaryErrorCode.NOT_INSTALLED, client);
    }
    return `/bin/${client}`;
  };
}

describe("missingDownloadBytes", () => {
  it("is 0 when both clients are installed and verified", async () => {
    const bytes = await missingDownloadBytes({
      verify: verifyWith([]),
      archiveBytes: (client) => SIZES[client],
    });

    expect(bytes).toBe(0);
  });

  it("counts only the clients that are missing", async () => {
    const bytes = await missingDownloadBytes({
      verify: verifyWith(["nimbus"]),
      archiveBytes: (client) => SIZES[client],
    });

    expect(bytes).toBe(SIZES.nimbus);
  });

  it("counts a binary that fails verification", async () => {
    const bytes = await missingDownloadBytes({
      verify: async () => {
        throw new NodeBinaryError(NodeBinaryErrorCode.VERIFICATION_FAILED, "x");
      },
      archiveBytes: (client) => SIZES[client],
    });

    expect(bytes).toBe(SIZES.geth + SIZES.nimbus);
  });

  it("passes on any other failure", async () => {
    const failure = new NodeBinaryError(
      NodeBinaryErrorCode.UNSUPPORTED_PLATFORM,
      "no pin",
    );

    await expect(
      missingDownloadBytes({
        verify: async () => {
          throw failure;
        },
        archiveBytes: (client) => SIZES[client],
      }),
    ).rejects.toBe(failure);
  });
});

describe("formatDownloadSize", () => {
  it("rounds up to whole megabytes", () => {
    expect(formatDownloadSize(100_000_001)).toBe("101 MB");
  });
});
