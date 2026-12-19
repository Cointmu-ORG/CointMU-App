import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createKeymanagerClient,
  KEYMANAGER_TIMEOUT_MS,
  KeymanagerCommand,
  KeymanagerError,
} from "./keymanagerClient";

const PORT = 5053;
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = "7e".repeat(32);
const PUBKEY = `0x${"ab".repeat(48)}`;
const ADDRESS = `0x${"11".repeat(20)}`;

interface Call {
  readonly url: string;
  readonly init: RequestInit;
}

describe("keymanager client (N11)", () => {
  let dir: string;
  let calls: Call[];

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "cointmu-keymanager-"));
    await writeFile(join(dir, "token"), `${TOKEN}\n`);
    calls = [];
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  function client(respond: () => Response | Promise<Response>) {
    return createKeymanagerClient({
      port: () => PORT,
      tokenPath: join(dir, "token"),
      fetch: async (input, init) => {
        calls.push({ url: String(input), init: init ?? {} });
        return respond();
      },
    });
  }

  it("lists the loaded pubkeys in lower case", async () => {
    const answer = { data: [{ validating_pubkey: PUBKEY.toUpperCase() }] };

    const keys = await client(() => Response.json(answer)).listKeystores();

    expect(keys).toEqual([PUBKEY]);
    expect(calls[0]?.url).toBe(`${BASE}/eth/v1/keystores`);
    expect(calls[0]?.init.method).toBe("GET");
  });

  it("uses only the allowlisted routes, each with the token", async () => {
    const api = client(() =>
      Response.json({ data: { pubkey: PUBKEY, ethaddress: ADDRESS } }),
    );

    await api.deleteKeystores([PUBKEY]);
    expect(await api.getFeeRecipient(PUBKEY)).toBe(ADDRESS);
    await api.setFeeRecipient(PUBKEY, ADDRESS);

    const feeUrl = `${BASE}/eth/v1/validator/${PUBKEY}/feerecipient`;
    expect(calls.map((c) => [c.init.method, c.url, c.init.body])).toEqual([
      [
        "DELETE",
        `${BASE}/eth/v1/keystores`,
        JSON.stringify({ pubkeys: [PUBKEY] }),
      ],
      ["GET", feeUrl, undefined],
      ["POST", feeUrl, JSON.stringify({ ethaddress: ADDRESS })],
    ]);
    for (const call of calls) {
      expect(new Headers(call.init.headers).get("authorization")).toBe(
        `Bearer ${TOKEN}`,
      );
      expect(call.init.redirect).toBe("error");
    }
  });

  it.each(["../keystores", "0xabcd", `${PUBKEY}/x`])(
    "refuses %s as a pubkey before any request",
    async (pubkey) => {
      const api = client(() => Response.json({}));

      await expect(api.getFeeRecipient(pubkey)).rejects.toThrow(TypeError);
      await expect(api.setFeeRecipient(pubkey, ADDRESS)).rejects.toThrow(
        TypeError,
      );
      await expect(api.deleteKeystores([pubkey])).rejects.toThrow(TypeError);
      expect(calls).toEqual([]);
    },
  );

  it("refuses a bad fee recipient before any request", async () => {
    const api = client(() => Response.json({}));

    await expect(api.setFeeRecipient(PUBKEY, "0x12")).rejects.toThrow(
      TypeError,
    );
    expect(calls).toEqual([]);
  });

  it.each([
    ["a refused token", () => new Response("bad", { status: 401 }), 401],
    [
      "a network error that names the request",
      () => Promise.reject(new Error(`${BASE} Bearer ${TOKEN} ${PUBKEY}`)),
      null,
    ],
    ["an answer that is not JSON", () => new Response("<html>"), 200],
    ["an answer of another shape", () => Response.json({ data: 5 }), 200],
  ])("keeps the token and the key out of the error of %s", async (...args) => {
    const [, respond, status] = args;

    const error: unknown = await client(respond)
      .getFeeRecipient(PUBKEY)
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(KeymanagerError);
    expect(error).toMatchObject({
      command: KeymanagerCommand.GET_FEE_RECIPIENT,
      status,
    });
    const printed = inspect(error, { depth: 10 });
    expect(printed).not.toContain(TOKEN);
    expect(printed).not.toContain(PUBKEY);
  });

  it("gives up after the timeout", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");

    await client(() => Response.json({ data: [] })).listKeystores();

    expect(timeout).toHaveBeenCalledWith(KEYMANAGER_TIMEOUT_MS);
    expect(calls[0]?.init.signal).toBe(timeout.mock.results[0]?.value);
    timeout.mockRestore();
  });
});
