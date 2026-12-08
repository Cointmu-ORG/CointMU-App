import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { Server, Users } from "lucide-react";
import { MockBadge } from "@/entities/staking-pool";
import { Badge, Button, Card, Notice } from "@/shared/ui";

interface StakingEntryProps {
  /** null until pools exist: the card says so instead of linking. */
  onDelegate: (() => void) | null;
  onValidator: () => void;
}

/**
 * Staking / Choose how to stake (empty state): delegate to a pool
 * (recommended) or follow a validator of your own.
 * @param props - Where each choice leads.
 * @returns The two choices and the risk notice.
 */
export function StakingEntry({
  onDelegate,
  onValidator,
}: StakingEntryProps): JSX.Element {
  const { t } = useTranslation(["staking"]);
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-bold text-slate-800 dark:text-gray-100">
          {t("staking:entry.title")}
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-gray-400">
          {t("staking:entry.subtitle")}
        </p>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="flex flex-col">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-accent" aria-hidden="true" />
            <h3 className="font-bold text-slate-800 dark:text-gray-100">
              {t("staking:entry.delegateTitle")}
            </h3>
            {onDelegate !== null && (
              <>
                <Badge tone="success">{t("staking:entry.recommended")}</Badge>
                <MockBadge />
              </>
            )}
          </div>
          <p className="mt-3 flex-1 text-sm text-slate-500 dark:text-gray-400">
            {t("staking:entry.delegateBody")}
          </p>
          {onDelegate === null ? (
            <p className="mt-5 text-sm font-medium text-slate-600 dark:text-gray-300">
              {t("staking:entry.delegateUnavailable")}
            </p>
          ) : (
            <Button className="mt-5 self-start" onClick={onDelegate}>
              {t("staking:entry.delegateAction")}
            </Button>
          )}
        </Card>
        <Card className="flex flex-col">
          <div className="flex items-center gap-2">
            <Server className="w-5 h-5 text-slate-500" aria-hidden="true" />
            <h3 className="font-bold text-slate-800 dark:text-gray-100">
              {t("staking:entry.validatorTitle")}
            </h3>
          </div>
          <p className="mt-3 flex-1 text-sm text-slate-500 dark:text-gray-400">
            {t("staking:entry.validatorBody")}
          </p>
          <Button
            variant="secondary"
            className="mt-5 self-start"
            onClick={onValidator}
          >
            {t("staking:entry.validatorAction")}
          </Button>
        </Card>
      </div>
      <Notice tone="info" title={t("staking:entry.riskTitle")}>
        {t("staking:entry.riskBody")}
      </Notice>
    </div>
  );
}
