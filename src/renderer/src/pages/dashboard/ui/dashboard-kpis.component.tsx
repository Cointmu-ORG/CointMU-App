import type { JSX } from "react";
import { useDashboardStaking } from "@/entities/validator";
import { useTrackedValidators } from "@/features/staking-validator";
import { isStakingAvailable } from "@/shared/model";
import {
  DashboardStatsGrid,
  type DashboardStatsGridProps,
} from "./dashboard-stats-grid.component";

type KpiProps = Omit<DashboardStatsGridProps, "staking">;

/** @returns The grid with the staking tiles, polling the beacon per epoch. */
function StakingStatsGrid(props: KpiProps): JSX.Element {
  const indices = useTrackedValidators((s) => s.indices);
  const staking = useDashboardStaking(indices);
  return <DashboardStatsGrid {...props} staking={staking} />;
}

/**
 * The dashboard KPI row. The beacon is polled only where Staking is
 * available (#194); elsewhere the grid keeps block time and peers.
 * @param props - The grid's non-staking values.
 * @returns The KPI grid.
 */
export function DashboardKpis(props: KpiProps): JSX.Element {
  return isStakingAvailable() ? (
    <StakingStatsGrid {...props} />
  ) : (
    <DashboardStatsGrid {...props} staking={null} />
  );
}
