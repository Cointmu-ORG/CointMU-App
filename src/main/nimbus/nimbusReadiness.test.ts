import { describe, expect, it } from "vitest";
import {
  NIMBUS_HEALTH_POLL_MS,
  NimbusNotReadyError,
  waitForNimbusHealth,
} from "./nimbusReadiness";

const URL = "http://127.0.0.1:5052";
const TIMEOUT_MS = 10_000;

type Answer = number | "refused";

/** A clock that only moves when the code under test sleeps. */
function harness(answers: readonly Answer[]) {
  let nowMs = 0;
  const requested: string[] = [];
  let call = 0;
  const fetchFake = (async (input: string | URL | Request) => {
    requested.push(String(input));
    const answer = answers[Math.min(call, answers.length - 1)];
    call += 1;
    if (answer === "refused") {
      throw new TypeError("fetch failed", {
        cause: Object.assign(new Error("connect ECONNREFUSED"), {
          code: "ECONNREFUSED",
        }),
      });
    }
    return new Response(null, { status: answer });
  }) as typeof fetch;
  return {
    requested,
    calls: () => call,
    options: {
      url: URL,
      timeoutMs: TIMEOUT_MS,
      fetch: fetchFake,
      sleep: async (ms: number) => {
        nowMs += ms;
      },
      now: () => nowMs,
    },
  };
}

describe("waitForNimbusHealth", () => {
  it("is ready on 200", async () => {
    const h = harness([200]);

    await waitForNimbusHealth(h.options);

    expect(h.requested).toEqual([`${URL}/eth/v1/node/health`]);
  });

  it("is ready on 206 (syncing)", async () => {
    const h = harness([206]);

    await expect(waitForNimbusHealth(h.options)).resolves.toBeUndefined();
  });

  it("retries on 503 until the node answers 200", async () => {
    const h = harness([503, 503, 200]);

    await waitForNimbusHealth(h.options);

    expect(h.calls()).toBe(3);
  });

  it("retries on ECONNREFUSED while the REST server is not up", async () => {
    const h = harness(["refused", 206]);

    await waitForNimbusHealth(h.options);

    expect(h.calls()).toBe(2);
  });

  it("throws NimbusNotReadyError after the timeout", async () => {
    const h = harness([503]);

    await expect(waitForNimbusHealth(h.options)).rejects.toBeInstanceOf(
      NimbusNotReadyError,
    );
    expect(h.calls()).toBe(TIMEOUT_MS / NIMBUS_HEALTH_POLL_MS);
  });
});
