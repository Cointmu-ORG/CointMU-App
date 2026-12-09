import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addressOf,
  buildChain,
  POS_NONCE,
  withdrawalOf,
} from "./blockIndex.fixtures";
import { BlockStore, DB_FILE_NAME } from "./blockStore";
import { MetaKey } from "./indexedBlock";

const HEAD_TIME = 1_800_000_000;

let dir: string;
let store: BlockStore;

function read<T>(sql: string): T {
  const db = new DatabaseSync(join(dir, DB_FILE_NAME), { readOnly: true });
  try {
    return db.prepare(sql).all() as T;
  } finally {
    db.close();
  }
}

const withdrawalRows = (): unknown[] =>
  read<unknown[]>("SELECT block_number, idx FROM withdrawals ORDER BY idx");
const mergeBlock = (): string | null => store.meta(MetaKey.MERGE_BLOCK);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "block-store-v2-"));
  store = BlockStore.open(dir);
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("v2 rows", () => {
  it("stores difficulty, nonce, slot and withdrawals of new blocks", () => {
    const chain = buildChain({ length: 6, headTime: HEAD_TIME, mergeAt: 4 });

    store.insert(chain, (block) =>
      block.difficulty === "0" ? block.number * 2 : null,
    );
    store.close();
    store = BlockStore.open(dir);

    expect(
      read<unknown[]>(
        "SELECT number, slot, difficulty, hex(nonce) AS nonce FROM blocks WHERE number >= 3 ORDER BY number",
      ),
    ).toEqual([
      {
        number: 3,
        slot: null,
        difficulty: "131072",
        nonce: "00000000000000FF",
      },
      { number: 4, slot: 8, difficulty: "0", nonce: POS_NONCE.slice(2) },
      { number: 5, slot: 10, difficulty: "0", nonce: POS_NONCE.slice(2) },
    ]);
    expect(
      read<unknown[]>(
        "SELECT idx, validator_index, hex(address) AS address, amount_gwei FROM withdrawals WHERE block_number = 5",
      ),
    ).toEqual([
      {
        idx: withdrawalOf(5).index,
        validator_index: 5,
        address: addressOf(5).slice(2).toUpperCase(),
        amount_gwei: withdrawalOf(5).amountGwei,
      },
    ]);
  });

  it("drops withdrawals with their block on a rollback", () => {
    store.insert(buildChain({ length: 6, headTime: HEAD_TIME, mergeAt: 2 }));

    store.deleteAbove(3);

    expect(withdrawalRows()).toEqual([
      { block_number: 2, idx: 2 },
      { block_number: 3, idx: 3 },
    ]);
  });
});

describe("the merge block", () => {
  it("records the first PoS block after a PoW parent", () => {
    store.insert(buildChain({ length: 10, headTime: HEAD_TIME, mergeAt: 6 }));

    expect(mergeBlock()).toBe("6");
  });

  it("finds the merge block when a backfill batch lands below it", () => {
    const chain = buildChain({ length: 10, headTime: HEAD_TIME, mergeAt: 6 });
    store.insert(chain.slice(6));
    expect(mergeBlock()).toBeNull();

    store.insert(chain.slice(0, 6));

    expect(mergeBlock()).toBe("6");
  });

  it("counts a 1.x row (no difficulty) as PoW", () => {
    const chain = buildChain({ length: 6, headTime: HEAD_TIME, mergeAt: 4 });
    store.insert(
      chain.slice(0, 4).map((block) => ({ ...block, difficulty: null })),
    );

    store.insert(chain.slice(4));

    expect(mergeBlock()).toBe("4");
  });

  it("records block 0 for a chain that is PoS from genesis", () => {
    store.insert(buildChain({ length: 3, headTime: HEAD_TIME, mergeAt: 0 }));

    expect(mergeBlock()).toBe("0");
  });

  it("records no merge block on a PoW chain", () => {
    store.insert(buildChain({ length: 5, headTime: HEAD_TIME }));

    expect(mergeBlock()).toBeNull();
  });
});
