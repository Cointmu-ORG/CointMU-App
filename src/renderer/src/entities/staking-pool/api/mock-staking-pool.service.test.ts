import { describe, expect, it } from "vitest";
import {
  PoolErrorName,
  PoolStatus,
  WithdrawalStatus,
  type Address,
} from "../model/staking-pool.types";
import { MOCK_NOW, cmu, mockPoolAddress } from "./mock-fixtures";
import {
  MOCK_MAX_PAGE_SIZE,
  MockStakingPoolService,
} from "./mock-staking-pool.service";
import { PoolError } from "./staking-pool.service";

const ME: Address = "0x1111111111111111111111111111111111111111";
const NUSANTARA = mockPoolAddress(1);
const KOPI_HELD = mockPoolAddress(3);
const LIGHTHOUSE_PAUSED = mockPoolAddress(4);
const GARUDA_FORCED = mockPoolAddress(5);
const PASSWORD = "pw";

const service = () => new MockStakingPoolService(() => MOCK_NOW);

async function expectPoolError(
  promise: Promise<unknown>,
  name: PoolErrorName,
): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(PoolError);
  await expect(promise).rejects.toMatchObject({ errorName: name });
}

describe("MockStakingPoolService reads", () => {
  it("lists every pool, delisted included, with the registry total", async () => {
    const { pools, total } = await service().getPools(0, MOCK_MAX_PAGE_SIZE);

    expect(total).toBe(7);
    expect(pools.map((p) => p.status)).toContain(PoolStatus.DELISTED);
    expect(pools.map((p) => p.status)).toContain(PoolStatus.CLOSED);
  });

  it("rejects a page above the max size", async () => {
    await expectPoolError(
      service().getPools(0, MOCK_MAX_PAGE_SIZE + 1),
      PoolErrorName.PAGE_LIMIT_TOO_LARGE,
    );
  });

  it("rejects an unknown pool", async () => {
    await expectPoolError(
      service().poolSummary(`0x${"9".repeat(40)}`),
      PoolErrorName.UNKNOWN_POOL,
    );
  });

  it("is deterministic across instances", async () => {
    const [a, b] = [service(), service()];

    expect(await a.positionOf(NUSANTARA, ME)).toEqual(
      await b.positionOf(NUSANTARA, ME),
    );
  });

  it("has a ticket in each state, newest first, owned by the caller", async () => {
    const tickets = await service().withdrawalRequestsOf(NUSANTARA, ME);

    expect(tickets.map((t) => [t.id, t.status])).toEqual([
      [12n, WithdrawalStatus.PENDING],
      [9n, WithdrawalStatus.FINALIZED],
      [4n, WithdrawalStatus.CLAIMED],
    ]);
    expect(tickets.every((t) => t.owner === ME)).toBe(true);
  });

  it("counts pending shares and claimable assets in the position", async () => {
    const position = await service().positionOf(NUSANTARA, ME);

    expect(position.pendingWithdrawalShares).toBe(cmu(200));
    expect(position.claimableAssets).toBe(cmu(150));
    expect(position.assets).toBeGreaterThan(position.costBasis);
  });

  it("reports the held report, paused deposits and forced exits", async () => {
    const s = service();

    expect(await s.heldReport(KOPI_HELD)).toMatchObject({ refSlot: 8_352 });
    expect(await s.heldReport(NUSANTARA)).toBeNull();
    expect((await s.getPool(LIGHTHOUSE_PAUSED)).isDepositsPaused).toBe(true);
    expect((await s.forcedExits(GARUDA_FORCED)).forcedExiting).toBe(2);
    expect((await s.poolSummary(GARUDA_FORCED)).exitingValidators).toBe(2);
  });
});

describe("MockStakingPoolService writes", () => {
  const write = { account: ME, password: PASSWORD };

  it("deposits into a position and records the event", async () => {
    const s = service();
    const before = await s.positionOf(NUSANTARA, ME);

    const { shares } = await s.deposit({
      ...write,
      pool: NUSANTARA,
      assets: cmu(10),
    });

    const after = await s.positionOf(NUSANTARA, ME);
    expect(after.shares).toBe(before.shares + shares);
    expect(after.costBasis).toBe(before.costBasis + cmu(10));
    expect((await s.eventsOf(NUSANTARA, ME))[0]).toMatchObject({
      kind: "Deposited",
      assets: cmu(10),
      timestamp: MOCK_NOW,
    });
  });

  it.each([
    [LIGHTHOUSE_PAUSED, cmu(1), PoolErrorName.DEPOSITS_PAUSED],
    [KOPI_HELD, cmu(1), PoolErrorName.REPORT_IS_HELD],
    [NUSANTARA, 0n, PoolErrorName.ZERO_AMOUNT],
  ])("rejects a deposit into %s of %s with %s", async (pool, assets, name) => {
    await expectPoolError(service().deposit({ ...write, pool, assets }), name);
  });

  it("still takes a withdrawal request while a report is held", async () => {
    const { requestId } = await service().requestWithdraw({
      ...write,
      pool: KOPI_HELD,
      shares: cmu(10),
    });

    expect(requestId).toBe(1n);
  });

  it("queues a withdrawal behind the existing tickets", async () => {
    const s = service();

    const { requestId } = await s.requestWithdraw({
      ...write,
      pool: NUSANTARA,
      shares: cmu(10),
    });

    const [newest] = await s.withdrawalRequestsOf(NUSANTARA, ME);
    expect(requestId).toBe(13n);
    expect(newest.status).toBe(WithdrawalStatus.PENDING);
    expect(newest.cumulativeMaxAssets).toBe(cmu(6_440) + newest.maxAssets);
  });

  it.each([
    [0n, PoolErrorName.ZERO_SHARES],
    [cmu(10_000), PoolErrorName.INSUFFICIENT_SHARES],
  ])("rejects a withdrawal of %s shares", async (shares, name) => {
    await expectPoolError(
      service().requestWithdraw({ ...write, pool: NUSANTARA, shares }),
      name,
    );
  });

  it("claims a finalized ticket once", async () => {
    const s = service();

    const { assets } = await s.claim({
      ...write,
      pool: NUSANTARA,
      requestId: 9n,
    });

    expect(assets).toBe(cmu(150));
    expect((await s.positionOf(NUSANTARA, ME)).claimableAssets).toBe(0n);
    await expectPoolError(
      s.claim({ ...write, pool: NUSANTARA, requestId: 9n }),
      PoolErrorName.INVALID_REQUEST_STATUS,
    );
  });

  it.each([
    [12n, PoolErrorName.INVALID_REQUEST_STATUS],
    [99n, PoolErrorName.UNKNOWN_REQUEST],
  ])("refuses to claim ticket %s", async (requestId, name) => {
    await expectPoolError(
      service().claim({ ...write, pool: NUSANTARA, requestId }),
      name,
    );
  });
});
