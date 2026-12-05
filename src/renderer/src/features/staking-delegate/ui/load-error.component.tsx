import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import { Button, Notice } from "@/shared/ui";

/** @returns A failed read with its cause and a retry. */
export function LoadError({
  detail,
  onRetry,
}: {
  detail: string;
  onRetry: () => void;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  return (
    <Notice tone="danger" title={t("staking:pools.loadFailed")}>
      <code className="block text-xs mb-3">{detail}</code>
      <Button
        size="sm"
        variant="secondary"
        leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
        onClick={onRetry}
      >
        {t("staking:state.retry")}
      </Button>
    </Notice>
  );
}
