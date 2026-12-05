import { useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import {
  MockBadge,
  PoolStatusBadge,
  canDeposit,
  poolBadgeOf,
  recentRewardsEarned,
  stakingPoolService,
  type Address,
  type WithdrawalRequest,
} from "@/entities/staking-pool";
import { Button, SkeletonCard } from "@/shared/ui";
import { formatCmu } from "@/shared/lib";
import { usePoolDetail } from "../model/pool-data.hook";
import { confirmAndWrite } from "../model/simulated-write";
import { ConfirmWriteDialog } from "./confirm-write-dialog.component";
import { DepositFlow } from "./deposit-flow.component";
import { PoolNotices } from "./pool-notices.component";
import { PoolTerms } from "./pool-terms.component";
import { PositionCard } from "./position-card.component";
import { RewardActivity } from "./reward-activity.component";
import { WithdrawFlow } from "./withdraw-flow.component";
import { WithdrawalTickets } from "./withdrawal-tickets.component";
import { LoadError } from "./load-error.component";

interface PoolDetailProps {
  pool: Address;
  account: Address;
  onBack: () => void;
}

type Flow =
  | { readonly kind: "none" }
  | { readonly kind: "deposit" }
  | { readonly kind: "withdraw" }
  | { readonly kind: "claim"; readonly ticket: WithdrawalRequest };

/**
 * Pool detail and, once the account has stake there, My position: notices,
 * position hero, withdrawal tickets, terms and activity.
 * @param props - The pool, the account and the way back to the list.
 * @returns The pool page.
 */
export function PoolDetail({
  pool,
  account,
  onBack,
}: PoolDetailProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const { state, reload } = usePoolDetail(pool, account);
  const [flow, setFlow] = useState<Flow>({ kind: "none" });
  const close = (): void => setFlow({ kind: "none" });
  const finish = (): void => {
    close();
    reload();
  };

  if (state.status === "loading") return <SkeletonCard />;
  if (state.status === "error")
    return <LoadError detail={state.detail} onRetry={reload} />;

  const { info, summary, position, tickets } = state.data;
  const isOpen = canDeposit(info.status, summary);
  const hasStake = position.shares > 0n || tickets.length > 0;
  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
      >
        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
        {t("staking:pools.back")}
      </button>
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold text-slate-800 dark:text-gray-100">
          {summary.name}
        </h2>
        <PoolStatusBadge badge={poolBadgeOf(info, summary.isReportHeld)} />
        <MockBadge />
        {!hasStake && (
          <Button
            className="ml-auto"
            disabled={!isOpen}
            onClick={() => setFlow({ kind: "deposit" })}
          >
            {t("staking:pool.delegate")}
          </Button>
        )}
      </header>
      <PoolNotices
        status={info.status}
        summary={summary}
        heldReport={state.data.heldReport}
        forcedExits={state.data.forcedExits}
      />
      {hasStake && (
        <PositionCard
          summary={summary}
          position={position}
          recentEarned={recentRewardsEarned(
            state.data.events,
            position,
            state.data.readAtSeconds,
          )}
          canAddMore={isOpen}
          onAddMore={() => setFlow({ kind: "deposit" })}
          onWithdraw={() => setFlow({ kind: "withdraw" })}
        />
      )}
      <WithdrawalTickets
        tickets={tickets}
        lastFinalizedCumulative={state.data.lastFinalizedCumulative}
        onClaim={(ticket) => setFlow({ kind: "claim", ticket })}
      />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <PoolTerms summary={summary} />
        {hasStake && (
          <RewardActivity events={state.data.events} shares={position.shares} />
        )}
      </div>
      {flow.kind === "deposit" && (
        <DepositFlow
          pool={pool}
          summary={summary}
          account={account}
          onClose={close}
          onDone={finish}
        />
      )}
      {flow.kind === "withdraw" && (
        <WithdrawFlow
          pool={pool}
          poolName={summary.name}
          account={account}
          position={position}
          onClose={close}
          onDone={finish}
        />
      )}
      {flow.kind === "claim" && (
        <ConfirmWriteDialog
          title={t("staking:tickets.claimTitle", {
            id: flow.ticket.id.toString(),
          })}
          rows={[
            {
              label: t("staking:withdraw.amount"),
              value: `${formatCmu(flow.ticket.assets)} CMU`,
            },
          ]}
          confirmLabel={t("staking:tickets.claim")}
          onBack={close}
          onConfirm={async (password) => {
            const outcome = await confirmAndWrite(password, () =>
              stakingPoolService.claim({
                pool,
                account,
                password,
                requestId: flow.ticket.id,
              }),
            );
            if (outcome.isOk) finish();
            return outcome;
          }}
        />
      )}
    </div>
  );
}
