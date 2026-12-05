import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import {
  WithdrawalStatus,
  queueAheadOf,
  type WithdrawalRequest,
} from "@/entities/staking-pool";
import { Badge, Button, Card, type BadgeTone } from "@/shared/ui";
import { formatCmu } from "@/shared/lib";
import { formatEventTime } from "../model/format-date";

interface WithdrawalTicketsProps {
  tickets: readonly WithdrawalRequest[];
  lastFinalizedCumulative: bigint;
  onClaim: (ticket: WithdrawalRequest) => void;
}

const TONES: Record<WithdrawalStatus, BadgeTone> = {
  [WithdrawalStatus.NONE]: "neutral",
  [WithdrawalStatus.PENDING]: "info",
  [WithdrawalStatus.FINALIZED]: "success",
  [WithdrawalStatus.CLAIMED]: "neutral",
};

/**
 * F3 Withdrawal requests: Queued (with the CMU ahead of it), Ready to claim
 * (finalized: the only place with a Claim button) and Claimed.
 * @param props - The account's tickets, queue position and claim handler.
 * @returns The ticket list, or nothing when there are none.
 */
export function WithdrawalTickets({
  tickets,
  lastFinalizedCumulative,
  onClaim,
}: WithdrawalTicketsProps): JSX.Element | null {
  const { t, i18n } = useTranslation(["staking"]);
  if (tickets.length === 0) return null;
  const labels: Record<WithdrawalStatus, string> = {
    [WithdrawalStatus.NONE]: "",
    [WithdrawalStatus.PENDING]: t("staking:tickets.queued"),
    [WithdrawalStatus.FINALIZED]: t("staking:tickets.ready"),
    [WithdrawalStatus.CLAIMED]: t("staking:tickets.claimed"),
  };
  const detailOf = (ticket: WithdrawalRequest): string => {
    if (ticket.status === WithdrawalStatus.PENDING) {
      return t("staking:tickets.ahead", {
        amount: formatCmu(queueAheadOf(ticket, lastFinalizedCumulative)),
      });
    }
    return t("staking:tickets.finalizedAt", {
      time: formatEventTime(ticket.finalizedAt, i18n.language),
    });
  };
  return (
    <Card padding="sm">
      <h3 className="text-sm font-bold text-slate-800 dark:text-gray-100 mb-3">
        {t("staking:tickets.title")}
      </h3>
      <ul className="divide-y divide-slate-100 dark:divide-gray-800">
        {tickets.map((ticket) => {
          const isPending = ticket.status === WithdrawalStatus.PENDING;
          return (
            <li
              key={ticket.id.toString()}
              className="flex items-center gap-4 py-3"
            >
              <span className="text-xs font-bold text-slate-400 w-10">
                #{ticket.id.toString()}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold tabular-nums text-slate-800 dark:text-gray-100">
                  {formatCmu(isPending ? ticket.maxAssets : ticket.assets)} CMU
                </p>
                <p className="text-xs text-slate-500 dark:text-gray-400">
                  {isPending ? t("staking:tickets.atMost") + " · " : ""}
                  {detailOf(ticket)}
                </p>
              </div>
              <Badge tone={TONES[ticket.status]}>{labels[ticket.status]}</Badge>
              {ticket.status === WithdrawalStatus.FINALIZED && (
                <Button size="sm" onClick={() => onClaim(ticket)}>
                  {t("staking:tickets.claim")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
