import { readFileSync } from "node:fs";

export interface RecordedCall {
  readonly method: string;
  readonly params: readonly unknown[];
  readonly response: { readonly result?: unknown; readonly error?: unknown };
}

interface SyntheticEntry {
  readonly synthetic: true;
  readonly note: string;
  readonly result: Record<string, unknown>;
}

interface PostMergeFixture {
  readonly source: string;
  readonly calls: readonly RecordedCall[];
  /** Not recorded (the devnet had no transactions); shaped like geth 1.17. */
  readonly syntheticTransaction: SyntheticEntry;
  readonly syntheticReceipt: SyntheticEntry;
}

/** Read-only replies recorded from a geth 1.17 node after the merge. */
export const postMerge = JSON.parse(
  readFileSync(new URL("./geth117-postmerge.json", import.meta.url), "utf8"),
) as PostMergeFixture;

/**
 * @param method - The recorded JSON-RPC method.
 * @param firstParam - The first param, to pick one of several calls.
 * @returns The recorded reply.
 * @throws Error when the fixture has no such call.
 */
export function recordedResponse(
  method: string,
  firstParam?: unknown,
): RecordedCall["response"] {
  const call = postMerge.calls.find(
    (entry) =>
      entry.method === method &&
      (firstParam === undefined || entry.params[0] === firstParam),
  );
  if (call === undefined) throw new Error(`no recorded ${method} call`);
  return call.response;
}

/** The recorded eth_getBlockByNumber result for a block tag. */
export function recordedBlock(tag: string): Record<string, unknown> {
  return recordedResponse("eth_getBlockByNumber", tag).result as Record<
    string,
    unknown
  >;
}
