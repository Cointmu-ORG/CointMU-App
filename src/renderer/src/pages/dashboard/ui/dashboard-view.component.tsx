import { getTransactions, toActivityRow } from "@/entities/transaction";
import { useAddressNameOf } from "@/entities/address-name";
import type { DerivedAccount } from "@/entities/account";
import {
  DASHBOARD_TICK_INTERVAL_MS,
  ACTIVITY_PAGE_SIZE,
  ACTIVITY_POLL_INTERVAL_MS,
} from "../config/dashboard.constants";
import {
  averageBlockTimeSeconds,
  txCountsOldestFirst,
} from "../lib/recent-block-stats";
import { useState, useEffect, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { usePagination } from "@/shared/lib";
import { useRecentBlocks } from "@/entities/block";
import { useAppStore } from "@/shared/model";
import { useWalletUiStore } from "@/features/wallet";
import { ActivityCacheService } from "@/features/wallet";
import type { WalletActivity } from "@bridge/types";
import { formatBlockNumber, formatDifficulty } from "@/shared/lib";
import { resolveHistoryAddresses } from "@/features/wallet";
import { DashboardHeader } from "./dashboard-header.component";
import { WalletOverviewCard } from "./wallet-overview-card.component";

import { NetworkHealthPanel } from "./network-health-panel.component";
import { DashboardStatsGrid } from "./dashboard-stats-grid.component";
import { LatestBlocks } from "./latest-blocks.component";
import { ActivityFeed } from "./activity-feed.component";
import { NodeSyncCard } from "./node-sync-card.component";
import { SkeletonCard, SkeletonList, Skeleton } from "@/shared/ui";
import { MiningSwitchBar } from "@/features/pos-transition";

interface DashboardProps {
  activeWalletAddress: string | null;
  accounts: DerivedAccount[];
  onNavigate: (view: string) => void;
}

/**
 * Primary dashboard view orchestrator. It sources global network and balance
 * state from the app store, the recent blocks from the node, and
 * the wallet activity history over IPC, derives the formatted display values,
 * and composes the layout from focused presentational sub-components. Navigation
 * intents are forwarded to the application router.
 * @param props - The active wallet address and the view navigation callback.
 * @returns The complete dashboard layout.
 */
function DashboardPage({
  activeWalletAddress,
  accounts,
  onNavigate,
}: DashboardProps): JSX.Element {
  const blockHeight = useAppStore((s) => s.blockHeight);
  const peerCount = useAppStore((s) => s.peerCount);
  const gasPriceGwei = useAppStore((s) => s.gasPriceGwei);
  const difficulty = useAppStore((s) => s.difficulty);
  const isConnected = useAppStore((s) => s.isConnected);
  const loading = useAppStore((s) => s.loading);
  const balance = useAppStore((s) => s.balance);
  const recentBlocks = useRecentBlocks(blockHeight, isConnected);
  const { t, i18n } = useTranslation(["common", "dashboard"]);
  const nameOf = useAddressNameOf();

  const historyFilter = useAppStore((s) => s.historyFilter);
  const setHistoryFilter = useAppStore((s) => s.setHistoryFilter);

  const historyAddresses = resolveHistoryAddresses(historyFilter, accounts);
  const historyKey = historyAddresses.join(",");

  const [activity, setActivity] = useState<WalletActivity[]>([]);
  useEffect(() => {
    const addresses = historyKey.length > 0 ? historyKey.split(",") : [];
    if (addresses.length === 0) {
      setActivity([]);
      return;
    }

    const combinedKey = addresses.join(",");
    const cached = ActivityCacheService.getActivity(combinedKey);
    if (cached) {
      setActivity(cached);
    }

    const fetcher = (): Promise<WalletActivity[]> => getTransactions(addresses);
    const onData = (data: WalletActivity[]): void => setActivity(data);

    ActivityCacheService.startActivityPolling(
      combinedKey,
      fetcher,
      onData,
      ACTIVITY_POLL_INTERVAL_MS,
    );

    return () => {
      ActivityCacheService.stopActivityPolling(combinedKey);
    };
  }, [historyKey]);

  // Built every render: the dashboard tick keeps the ages current.
  const activityRows = activity.map((item) =>
    toActivityRow(item, t, i18n.language, nameOf),
  );
  const activityPagination = usePagination(activityRows, ACTIVITY_PAGE_SIZE);

  const [, setCurrentTime] = useState<number>(Date.now());
  useEffect(() => {
    const tickInterval = setInterval(
      () => setCurrentTime(Date.now()),
      DASHBOARD_TICK_INTERVAL_MS,
    );
    return () => clearInterval(tickInterval);
  }, []);

  const blockTimeSeconds = isConnected
    ? averageBlockTimeSeconds(recentBlocks)
    : null;
  const recentTxCounts = txCountsOldestFirst(recentBlocks);
  const recentTxTotal = recentTxCounts.reduce((sum, count) => sum + count, 0);

  const difficultyDisplay = isConnected ? formatDifficulty(difficulty) : "--";
  const gasDisplay = isConnected && gasPriceGwei !== null ? gasPriceGwei : "0";
  const blockDisplay = isConnected ? formatBlockNumber(blockHeight) : "--";
  const peerDisplay =
    isConnected && peerCount !== null ? String(peerCount) : "--";

  const smartContractsCount = activeWalletAddress
    ? activity.filter(
        (tx) =>
          tx.from?.toLowerCase() === activeWalletAddress.toLowerCase() &&
          !tx.to,
      ).length
    : 0;

  const abbrAddress = activeWalletAddress
    ? `${activeWalletAddress.substring(0, 6)}...${activeWalletAddress.substring(activeWalletAddress.length - 4)}`
    : "--";

  const activeAccount = accounts.find(
    (account) =>
      account.address.toLowerCase() ===
      (activeWalletAddress ?? "").toLowerCase(),
  );
  const walletLabel = activeAccount?.label ?? t("common:sidebar.wallet");

  /**
   * Opens the wallet receive flow by priming the wallet modal state and routing
   * the user to the wallet view.
   */
  const handleReceive = (): void => {
    useWalletUiStore.getState().setModalState("RECEIVE");
    onNavigate("wallet");
  };

  /**
   * Opens the wallet send flow by priming the wallet modal state and routing the
   * user to the wallet view.
   */
  const handleSend = (): void => {
    useWalletUiStore.getState().setModalState("SEND");
    onNavigate("wallet");
  };

  /**
   * Routes the user to the explorer view to browse the full block history.
   */
  const handleViewAllBlocks = (): void => onNavigate("explorer");

  if (loading) {
    return (
      <div className="flex flex-col h-full bg-slate-50/80 dark:bg-gray-950">
        <DashboardHeader
          isConnected={false}
          onReceive={handleReceive}
          onSend={handleSend}
        />
        <main className="flex-1 overflow-y-auto px-8 pb-8 space-y-5">
          <div className="grid grid-cols-[1.35fr_1fr] gap-5">
            <Skeleton className="rounded-2xl bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 h-48" />
            <Skeleton className="rounded-2xl bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 h-48" />
          </div>
          <div className="grid grid-cols-3 gap-5">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
          <div className="grid grid-cols-2 gap-5 min-h-0">
            <div className="rounded-2xl bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 dark:border-gray-800 flex items-center justify-between">
                <Skeleton className="w-24 h-5" />
                <Skeleton className="w-16 h-4" />
              </div>
              <SkeletonList itemCount={4} />
            </div>
            <div className="rounded-2xl bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 dark:border-gray-800 flex items-center justify-between">
                <Skeleton className="w-32 h-5" />
                <Skeleton className="w-16 h-4" />
              </div>
              <SkeletonList itemCount={4} />
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-slate-50/80 dark:bg-gray-950">
      <DashboardHeader
        isConnected={isConnected}
        onReceive={handleReceive}
        onSend={handleSend}
      />

      <main className="flex-1 overflow-y-auto px-8 pb-8 space-y-5">
        <MiningSwitchBar />
        <div className="grid grid-cols-[1.35fr_1fr] gap-5">
          <WalletOverviewCard
            balance={balance}
            abbrAddress={abbrAddress}
            activeWalletAddress={activeWalletAddress}
            walletLabel={walletLabel}
            onSend={handleSend}
            onReceive={handleReceive}
          />
          <NetworkHealthPanel
            isConnected={isConnected}
            blockDisplay={blockDisplay}
            peerDisplay={peerDisplay}
            difficultyDisplay={difficultyDisplay}
            gasDisplay={gasDisplay}
            recentBlockCount={recentBlocks.length}
            recentTxTotal={recentTxTotal}
            recentTxCounts={recentTxCounts}
          />
        </div>

        <NodeSyncCard isConnected={isConnected} />

        <DashboardStatsGrid
          isConnected={isConnected}
          blockTimeSeconds={blockTimeSeconds}
          sampledBlockCount={recentBlocks.length}
          peerDisplay={peerDisplay}
          smartContractsCount={smartContractsCount}
        />

        <div className="grid grid-cols-2 gap-5 min-h-0">
          <LatestBlocks
            isConnected={isConnected}
            recentBlocks={recentBlocks}
            activeWalletAddress={activeWalletAddress}
            onViewAll={handleViewAllBlocks}
          />
          <ActivityFeed
            isConnected={isConnected}
            activity={activityRows}
            pageItems={activityPagination.pageItems}
            currentPage={activityPagination.currentPage}
            totalPages={activityPagination.totalPages}
            onPageChange={activityPagination.setPage}
            onReceive={handleReceive}
            accounts={accounts}
            historyFilter={historyFilter}
            onFilterChange={setHistoryFilter}
          />
        </div>
      </main>
    </div>
  );
}

export { DashboardPage };
