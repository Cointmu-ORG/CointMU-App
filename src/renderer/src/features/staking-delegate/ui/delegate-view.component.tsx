import { useState, type JSX } from "react";
import type { Address } from "@/entities/staking-pool";
import { SkeletonTable } from "@/shared/ui";
import { usePools } from "../model/pool-data.hook";
import { LoadError } from "./load-error.component";
import { PoolDetail } from "./pool-detail.component";
import { PoolList } from "./pool-list.component";

/**
 * Delegate tab: the pool list, or one pool's page.
 * @param props - The wallet account delegating.
 * @returns The current delegate screen.
 */
export function DelegateView({ account }: { account: Address }): JSX.Element {
  const { state, reload } = usePools();
  const [openPool, setOpenPool] = useState<Address | null>(null);

  if (openPool !== null) {
    return (
      <PoolDetail
        pool={openPool}
        account={account}
        onBack={() => {
          setOpenPool(null);
          reload();
        }}
      />
    );
  }
  if (state.status === "loading") return <SkeletonTable />;
  if (state.status === "error") {
    return <LoadError detail={state.detail} onRetry={reload} />;
  }
  return <PoolList pools={state.data} onOpen={setOpenPool} />;
}
