import { describe, expect, it, vi } from "vitest";
import {
  BEACON_TIMEOUT_MS,
  BeaconError,
  createBeaconClient,
  slotDurationFromSpec,
} from "./beaconClient";

const BASE = "http://192.0.2.7:8587";
const PUBKEY = `0x${"ab".repeat(48)}`;
const VALIDATOR = {
  index: "0",
  balance: "32000001392",
  status: "active_ongoing",
  validator: {
    pubkey: PUBKEY,
    effective_balance: "32000000000",
    slashed: false,
    activation_epoch: "0",
    exit_epoch: "18446744073709551615",
    withdrawable_epoch: "18446744073709551615",
    withdrawal_credentials: "0x01",
  },
};

function fakeFetch(body: unknown, status = 200) {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    Response.json(body, { status }),
  );
}

describe("beacon client requests", () => {
  it("POSTs validator ids under the env origin with a timeout", async () => {
    const fetchFn = fakeFetch({
      execution_optimistic: false,
      data: [VALIDATOR],
    });
    const timeout = vi.spyOn(AbortSignal, "timeout");

    const data = await createBeaconClient(BASE, fetchFn).validators("head", [
      "0",
    ]);

    expect(data).toEqual([VALIDATOR]);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(`${BASE}/eth/v1/beacon/states/head/validators`);
    expect(init).toMatchObject({ method: "POST", body: '{"ids":["0"]}' });
    expect(timeout).toHaveBeenCalledWith(BEACON_TIMEOUT_MS);
  });

  it("GETs proposer duties without a body", async () => {
    const fetchFn = fakeFetch({
      data: [{ pubkey: PUBKEY, validator_index: "50", slot: "672" }],
    });

    await createBeaconClient(BASE, fetchFn).proposerDuties(21);

    expect(fetchFn.mock.calls[0][0]).toBe(
      `${BASE}/eth/v1/validator/duties/proposer/21`,
    );
    expect(fetchFn.mock.calls[0][1]).toMatchObject({ method: "GET" });
    expect(fetchFn.mock.calls[0][1]?.body).toBeUndefined();
  });

  it("GETs the active validators at head and returns only their count", async () => {
    const fetchFn = fakeFetch({ data: [VALIDATOR, VALIDATOR, VALIDATOR] });

    const count = await createBeaconClient(
      BASE,
      fetchFn,
    ).activeValidatorCount();

    expect(count).toBe(3);
    expect(fetchFn.mock.calls[0][0]).toBe(
      `${BASE}/eth/v1/beacon/states/head/validators?status=active`,
    );
    expect(fetchFn.mock.calls[0][1]).toMatchObject({ method: "GET" });
  });

  it("reads the slot length from the chain spec", async () => {
    const fetchFn = fakeFetch({
      data: { SECONDS_PER_SLOT: "6", SLOT_DURATION_MS: "6000" },
    });

    expect(await createBeaconClient(BASE, fetchFn).slotDurationMs()).toBe(6000);
    expect(fetchFn.mock.calls[0][0]).toBe(`${BASE}/eth/v1/config/spec`);
  });
});

describe("blockExists", () => {
  it("is true for a header and false for a slot without a block", async () => {
    const header = { data: { header: { message: { slot: "89853" } } } };
    const found = fakeFetch(header);
    const missed = fakeFetch({ code: 404, message: "NOT_FOUND" }, 404);

    expect(await createBeaconClient(BASE, found).blockExists(89853)).toBe(true);
    expect(await createBeaconClient(BASE, missed).blockExists(89854)).toBe(
      false,
    );
    expect(String(found.mock.calls[0][0])).toBe(
      `${BASE}/eth/v1/beacon/headers/89853`,
    );
  });

  it("throws for any other failure", async () => {
    const failing = fakeFetch({ code: 503 }, 503);

    await expect(
      createBeaconClient(BASE, failing).blockExists(1),
    ).rejects.toBeInstanceOf(BeaconError);
  });
});

describe("beacon client rejects bad responses", () => {
  const LIVE = { index: "0", is_live: true };

  it.each([
    ["no data field", { result: [LIVE] }],
    ["data that is not an array", { data: LIVE }],
    ["is_live as a string", { data: [{ index: "0", is_live: "true" }] }],
    ["index as a number", { data: [{ index: 0, is_live: true }] }],
    ["a missing field", { data: [{ index: "0" }] }],
    ["one bad item among good ones", { data: [LIVE, null] }],
    ["a body that is an array", [LIVE]],
  ])("liveness with %s", async (_name, body) => {
    const client = createBeaconClient(BASE, fakeFetch(body));

    await expect(client.liveness(20, ["0"])).rejects.toThrow(BeaconError);
  });

  it("validators with a nested field of the wrong type", async () => {
    const broken = {
      ...VALIDATOR,
      validator: { ...VALIDATOR.validator, slashed: "no" },
    };
    const client = createBeaconClient(BASE, fakeFetch({ data: [broken] }));

    await expect(client.validators("head", [])).rejects.toThrow(BeaconError);
  });

  it("attestation rewards without total_rewards", async () => {
    const client = createBeaconClient(
      BASE,
      fakeFetch({ data: { ideal_rewards: [] } }),
    );

    await expect(client.attestationRewards(19, [])).rejects.toThrow(
      BeaconError,
    );
  });

  it("sync duties whose committee indices are not strings", async () => {
    const duty = {
      pubkey: PUBKEY,
      validator_index: "0",
      validator_sync_committee_indices: [15],
    };
    const client = createBeaconClient(BASE, fakeFetch({ data: [duty] }));

    await expect(client.syncDuties(21, ["0"])).rejects.toThrow(BeaconError);
  });

  it("an HTTP error status", async () => {
    const client = createBeaconClient(
      BASE,
      fakeFetch({ code: 400, message: "BAD_REQUEST" }, 400),
    );

    await expect(client.liveness(1, ["0"])).rejects.toThrow("HTTP 400");
  });

  it("an HTTP error status, keeping the status for the caller", async () => {
    const client = createBeaconClient(BASE, fakeFetch({}, 403));

    await expect(client.activeValidatorCount()).rejects.toMatchObject({
      name: "BeaconError",
      httpStatus: 403,
    });
  });

  it("active validators with a malformed entry", async () => {
    const client = createBeaconClient(
      BASE,
      fakeFetch({ data: [VALIDATOR, { index: "1" }] }),
    );

    await expect(client.activeValidatorCount()).rejects.toThrow(BeaconError);
  });

  it("a body that is not JSON", async () => {
    const fetchFn = vi.fn(async () => new Response("<html>"));
    const client = createBeaconClient(BASE, fetchFn);

    await expect(client.proposerDuties(1)).rejects.toThrow("no JSON");
  });

  it("a transport failure or timeout", async () => {
    const fetchFn = vi.fn(async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    const client = createBeaconClient(BASE, fetchFn);

    await expect(client.slotDurationMs()).rejects.toThrow("unreachable");
  });
});

describe("slotDurationFromSpec", () => {
  it("prefers SLOT_DURATION_MS", () => {
    expect(
      slotDurationFromSpec({ SLOT_DURATION_MS: "4000", SECONDS_PER_SLOT: "6" }),
    ).toBe(4000);
  });

  it("falls back to SECONDS_PER_SLOT", () => {
    expect(slotDurationFromSpec({ SECONDS_PER_SLOT: "6" })).toBe(6000);
  });

  it.each([{}, { SECONDS_PER_SLOT: "0" }, { SECONDS_PER_SLOT: 12 }])(
    "has no 12 s default for %j",
    (spec) => {
      expect(() => slotDurationFromSpec(spec)).toThrow(BeaconError);
    },
  );
});
