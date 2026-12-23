import { describe, expect, it, vi } from "vitest";
import type { RoutedEndpoint } from "../network/gatewayHttp";
import { broadcastExit } from "./exitBroadcast";
import nimbus from "./fixtures/nimbus-exit-v26.11.2.json";

const server = (id: string, status: number) => {
  const fetchFn = vi.fn<typeof fetch>(
    async () => new Response(null, { status }),
  );
  const endpoint: RoutedEndpoint = {
    id,
    rpcUrl: `https://${id}.test`,
    beaconUrl: `https://${id}.test`,
    fetch: fetchFn,
  };
  return { endpoint, fetchFn };
};

describe("broadcastExit", () => {
  it("posts the exit to every server", async () => {
    const [local, gateway] = [server("local", 200), server("a", 200)];

    await broadcastExit([local.endpoint, gateway.endpoint], nimbus.body);

    for (const { endpoint, fetchFn } of [local, gateway]) {
      expect(fetchFn).toHaveBeenCalledOnce();
      const [url, init] = fetchFn.mock.calls[0];
      expect(url).toBe(
        `${endpoint.beaconUrl}/eth/v1/beacon/pool/voluntary_exits`,
      );
      expect(init).toMatchObject({
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      expect(JSON.parse(String(init?.body))).toEqual(nimbus.body);
    }
  });

  it("is sent when one server takes it", async () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue();
    const endpoints = [server("local", 200), server("a", 405)];

    await expect(
      broadcastExit(
        endpoints.map(({ endpoint }) => endpoint),
        nimbus.body,
      ),
    ).resolves.toBeUndefined();
    expect(JSON.stringify(warn.mock.calls)).toContain("405");
    warn.mockRestore();
  });

  it.each([[[]], [[405, 400]]])(
    "is refused when no server takes it: %j",
    async (statuses: number[]) => {
      const warn = vi.spyOn(console, "warn").mockReturnValue();
      const endpoints = statuses.map((s, i) => server(`s${i}`, s).endpoint);

      await expect(broadcastExit(endpoints, nimbus.body)).rejects.toMatchObject(
        { code: "EXIT_REFUSED" },
      );
      warn.mockRestore();
    },
  );
});
