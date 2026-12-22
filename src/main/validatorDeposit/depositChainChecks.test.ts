import { describe, expect, it } from "vitest";
import type { RoutedEndpoint } from "../network/gatewayHttp";
import { LOCAL_ENDPOINT_ID } from "../network/localNodeSource";
import { checkDepositOnChain } from "./depositChainChecks";

const PUBKEY = `0x${"ab".repeat(48)}`;
const CONTRACT = "0x00000000219ab540356cBB839Cbe05303d7705Fa";
const SUBJECT = { pubkey: PUBKEY, chainId: 19129, contract: CONTRACT };

interface Answers {
  readonly contract?: unknown;
  readonly validators?: unknown;
  readonly pending?: unknown;
  readonly isDown?: boolean;
}

function endpoint(id: string, answers: Answers = {}): RoutedEndpoint {
  const {
    contract = { chain_id: "19129", address: CONTRACT.toLowerCase() },
    validators = [],
    pending = [],
  } = answers;
  return {
    id,
    rpcUrl: `https://${id}.test`,
    beaconUrl: `https://${id}.test`,
    fetch: async (input) => {
      if (answers.isDown) throw new TypeError("ECONNREFUSED");
      const url = String(input);
      const data = url.endsWith("/eth/v1/config/deposit_contract")
        ? contract
        : url.endsWith(`/states/head/validators?id=${PUBKEY}`)
          ? validators
          : url.endsWith("/states/head/pending_deposits")
            ? pending
            : undefined;
      return new Response(JSON.stringify({ data }));
    },
  };
}

const code = (value: string) => expect.objectContaining({ code: value });

describe("checkDepositOnChain", () => {
  it("accepts a new key when two gateways agree", async () => {
    const pair = { primary: endpoint("a"), secondary: endpoint("b") };

    await expect(checkDepositOnChain(pair, SUBJECT)).resolves.toBeUndefined();
  });

  it("needs only the local node", async () => {
    const pair = { primary: endpoint(LOCAL_ENDPOINT_ID), secondary: null };

    await expect(checkDepositOnChain(pair, SUBJECT)).resolves.toBeUndefined();
  });

  it("refuses with no server or a single gateway", async () => {
    const single = { primary: endpoint("a"), secondary: null };

    await expect(checkDepositOnChain(null, SUBJECT)).rejects.toThrow(
      code("DEPOSIT_UNCHECKED"),
    );
    await expect(checkDepositOnChain(single, SUBJECT)).rejects.toThrow(
      code("DEPOSIT_UNCHECKED"),
    );
  });

  it.each<[string, Answers, string]>([
    [
      "another contract",
      { contract: { chain_id: "19129", address: `0x${"11".repeat(20)}` } },
      "DEPOSIT_CONTRACT_MISMATCH",
    ],
    [
      "another chain",
      { contract: { chain_id: "1", address: CONTRACT } },
      "DEPOSIT_CONTRACT_MISMATCH",
    ],
    ["no contract", { contract: {} }, "DEPOSIT_CONTRACT_MISMATCH"],
    ["a known validator", { validators: [{}] }, "ALREADY_ON_CHAIN"],
    [
      "a pending deposit of the key",
      {
        pending: [
          { pubkey: `0x${"cd".repeat(48)}` },
          { pubkey: PUBKEY.toUpperCase().replace("0X", "0x") },
        ],
      },
      "ALREADY_ON_CHAIN",
    ],
    ["no validator list", { validators: {} }, "DEPOSIT_UNCHECKED"],
    ["no pending list", { pending: null }, "DEPOSIT_UNCHECKED"],
    ["a nameless pending deposit", { pending: [{}] }, "DEPOSIT_UNCHECKED"],
    ["no answer", { isDown: true }, "DEPOSIT_UNCHECKED"],
  ])("refuses if a gateway gives %s", async (_case, answers, refusal) => {
    const good = endpoint("a");
    const bad = endpoint("b", answers);

    await expect(
      checkDepositOnChain({ primary: good, secondary: bad }, SUBJECT),
    ).rejects.toThrow(code(refusal));
    await expect(
      checkDepositOnChain({ primary: bad, secondary: good }, SUBJECT),
    ).rejects.toThrow(code(refusal));
  });

  it("ignores pending deposits of other keys", async () => {
    const other = { pending: [{ pubkey: `0x${"cd".repeat(48)}` }] };
    const pair = {
      primary: endpoint("a", other),
      secondary: endpoint("b", other),
    };

    await expect(checkDepositOnChain(pair, SUBJECT)).resolves.toBeUndefined();
  });
});
