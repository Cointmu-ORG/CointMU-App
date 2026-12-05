import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import type { StakingNetwork } from "@/entities/validator";
import { Card } from "@/shared/ui";

const MS_PER_SECOND = 1_000;

/**
 * Slot, epoch and finality of the beacon chain, with the slot length read
 * from /eth/v1/config/spec.
 * @param props - The network read.
 * @returns The network strip.
 */
export function NetworkStatus({
  network,
}: {
  network: StakingNetwork;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const { head, spec, currentEpoch } = network;
  const items = [
    {
      key: "slot",
      label: t("staking:network.slot"),
      value: head.headSlot.toLocaleString(),
    },
    {
      key: "epoch",
      label: t("staking:network.epoch"),
      value: currentEpoch.toLocaleString(),
    },
    {
      key: "finalized",
      label: t("staking:network.finalized"),
      value: head.finalizedEpoch.toLocaleString(),
    },
    {
      key: "justified",
      label: t("staking:network.justified"),
      value: head.justifiedEpoch.toLocaleString(),
    },
    {
      key: "slotLength",
      label: t("staking:network.slotLength"),
      value: t("staking:network.seconds", {
        count: spec.slotDurationMs / MS_PER_SECOND,
      }),
    },
  ];
  return (
    <Card padding="sm">
      <dl className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        {items.map((item) => (
          <div key={item.key}>
            <dt className="text-[10px] font-semibold tracking-wider uppercase text-slate-400">
              {item.label}
            </dt>
            <dd className="mt-1 text-sm font-bold tabular-nums text-slate-800 dark:text-gray-100">
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
