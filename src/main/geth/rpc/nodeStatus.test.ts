import { describe, expect, it, vi } from "vitest";
import { callGethRpc } from "./rpcUtils";
import { readNodeStatus } from "./nodeStatus";

vi.mock("./rpcUtils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./rpcUtils")>()),
  callGethRpc: vi.fn((_port: number, method: string) =>
    Promise.resolve(method === "net_peerCount" ? "0x3" : false),
  ),
}));

describe("readNodeStatus", () => {
  it("reads sync and peers from the servers and never asks for mining", async () => {
    const status = await readNodeStatus(0);

    expect(status).toEqual({
      isOnline: true,
      syncPercent: null,
      isMining: false,
      peers: 3,
    });
    const methods = vi.mocked(callGethRpc).mock.calls.map((call) => call[1]);
    expect(methods).not.toContain("eth_mining");
  });
});
