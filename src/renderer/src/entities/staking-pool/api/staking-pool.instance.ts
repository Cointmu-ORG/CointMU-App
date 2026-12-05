import { MockStakingPoolService } from "./mock-staking-pool.service";
import type { StakingPoolService } from "./staking-pool.service";

/**
 * The pool service the app uses. The only line to change when the pool
 * contracts ship: put the contract client here; the UI talks to the
 * StakingPoolService interface only.
 */
export const stakingPoolService: StakingPoolService =
  new MockStakingPoolService();
