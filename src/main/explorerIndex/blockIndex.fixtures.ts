import {
  BlockSourceError,
  type BlockSource,
  type ChainHead,
} from "./blockSource";
import type { IndexedBlock, Withdrawal } from "./indexedBlock";

export const SECONDS_PER_DAY = 86_400;
export const BLOCK_TIME_SECONDS = 13;
export const POW_DIFFICULTY = "131072";
export const POW_NONCE = "0x00000000000000ff";
export const POS_NONCE = "0x0000000000000000";
const HASH_HEX_DIGITS = 64;
const ADDRESS_HEX_DIGITS = 40;
const FORK_STRIDE = 1_000_000_000;
const WITHDRAWAL_GWEI = 1_000_000;

/** One withdrawal per PoS block, paid to validator `number` (the test chain's own numbering). */
export function withdrawalOf(number: number): Withdrawal {
  return {
    index: number,
    validatorIndex: number,
    address: addressOf(number),
    amountGwei: WITHDRAWAL_GWEI,
  };
}

/** A deterministic lowercase 0x hash for block `number` on chain `fork`. */
export function hashOf(number: number, fork = 0): string {
  return (
    "0x" +
    (fork * FORK_STRIDE + number + 1)
      .toString(16)
      .padStart(HASH_HEX_DIGITS, "0")
  );
}

/** A lowercase 0x address. */
export function addressOf(id: number): string {
  return "0x" + id.toString(16).padStart(ADDRESS_HEX_DIGITS, "0");
}

export interface ChainOptions {
  readonly length: number;
  /** Timestamp of the last block. */
  readonly headTime: number;
  readonly minerOf?: (number: number) => string;
  /** Blocks from this height on belong to `fork` (a reorged branch). */
  readonly forkFrom?: number;
  readonly fork?: number;
  readonly blockTimeSeconds?: number;
  /** Blocks from this height on are PoS: difficulty "0", a zero nonce, one withdrawal. */
  readonly mergeAt?: number;
}

/** Builds a linked chain with one block every blockTimeSeconds (default 13) up to headTime. */
export function buildChain(options: ChainOptions): IndexedBlock[] {
  const {
    length,
    headTime,
    forkFrom = Infinity,
    fork = 0,
    blockTimeSeconds = BLOCK_TIME_SECONDS,
    mergeAt = Infinity,
  } = options;
  const minerOf = options.minerOf ?? (() => addressOf(1));
  const forkOf = (n: number): number => (n >= forkFrom ? fork : 0);
  return Array.from({ length }, (_, n) => ({
    number: n,
    hash: hashOf(n, forkOf(n)),
    parentHash: n === 0 ? hashOf(-1) : hashOf(n - 1, forkOf(n - 1)),
    timestamp: n === 0 ? 0 : headTime - (length - 1 - n) * blockTimeSeconds,
    miner: minerOf(n),
    difficulty: n >= mergeAt ? "0" : POW_DIFFICULTY,
    nonce: n >= mergeAt ? POS_NONCE : POW_NONCE,
    withdrawals: n >= mergeAt ? [withdrawalOf(n)] : [],
  }));
}

/** An in-memory node: serves `chain`, which a test may replace (reorg, reset). */
export class FakeBlockSource implements BlockSource {
  chain: IndexedBlock[];
  isReachable = true;
  isSyncing = false;
  /** The finalized block the source reports; null before the merge. */
  finalized: number | null = null;
  blockRequests = 0;

  constructor(chain: IndexedBlock[]) {
    this.chain = chain;
  }

  async chainHead(): Promise<ChainHead> {
    this.assertReachable();
    return {
      head: this.chain.length - 1,
      genesisHash: this.chain[0].hash,
      isSyncing: this.isSyncing,
      finalized: this.finalized,
    };
  }

  async blocks(numbers: readonly number[]): Promise<IndexedBlock[]> {
    this.assertReachable();
    this.blockRequests++;
    return numbers.map((n) => {
      const block = this.chain[n];
      if (block === undefined)
        throw new BlockSourceError(`block ${n} not available`);
      return block;
    });
  }

  private assertReachable(): void {
    if (!this.isReachable) throw new BlockSourceError("node unreachable");
  }
}
