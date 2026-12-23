import { useCallback, useState, type JSX } from "react";
import { useTranslation } from "react-i18next";
import type { DerivedAccount } from "@/entities/account";
import {
  exitTimesOf,
  type StakingSnapshot,
  type ValidatorSnapshot,
  ValidatorState,
} from "@/entities/validator";
import { SendConfirmModal, usePasswordRequired } from "@/features/wallet";
import { Button, Notice } from "@/shared/ui";
import { useWalletExit } from "../model/wallet-exit.hook";
import { ExitDialog } from "./exit-dialog.component";

/** The typed index, then the wallet's review; main checks and sends. */
function WalletExitDialog({
  account,
  index,
  earliestPayoutMs,
  onSent,
  onClose,
}: {
  account: DerivedAccount;
  index: string;
  earliestPayoutMs: number;
  onSent: () => void;
  onClose: () => void;
}): JSX.Element {
  const { t } = useTranslation(["staking"]);
  const isPasswordRequired = usePasswordRequired();
  const flow = useWalletExit(account, isPasswordRequired, onSent);
  if (flow.summary !== null) {
    return (
      <SendConfirmModal
        summary={flow.summary}
        isPasswordRequired={isPasswordRequired}
        onBack={flow.back}
        onConfirm={flow.confirm}
      />
    );
  }
  return (
    <ExitDialog
      index={index}
      earliestPayoutMs={earliestPayoutMs}
      submitLabel={t("staking:exit.review")}
      isBusy={flow.isPreparing}
      error={flow.error}
      onSubmit={(typed) => void flow.prepare(typed)}
      onClose={onClose}
    />
  );
}

interface WalletExitProps {
  /** The active account; undefined before a wallet exists. */
  account: DerivedAccount | undefined;
  validator: ValidatorSnapshot;
  staking: StakingSnapshot;
}

/**
 * The exit without the validator key (EIP-7002): only the wallet the balance
 * goes to can ask for it.
 * @param props - The active account, the shown validator and the chain.
 * @returns The block; nothing for any other wallet, or while the validator
 *   cannot exit.
 */
export function WalletExit({
  account,
  validator,
  staking,
}: WalletExitProps): JSX.Element | null {
  const { t } = useTranslation(["staking"]);
  const [isOpen, setIsOpen] = useState(false);
  const [sentIndex, setSentIndex] = useState<string | null>(null);
  const close = useCallback(() => setIsOpen(false), []);
  const { index, state } = validator.view;
  const times = exitTimesOf(validator, staking.network, staking.readAt);
  const isOwner =
    account !== undefined &&
    validator.withdrawalAddress?.toLowerCase() ===
      account.address.toLowerCase();
  if (!isOwner || state !== ValidatorState.ACTIVE || !times.canExit)
    return null;
  if (sentIndex === index) {
    return (
      <Notice tone="info" title={t("staking:exit.walletSentTitle")}>
        {t("staking:exit.walletSentBody")}
      </Notice>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-600 dark:text-gray-400">
        {t("staking:exit.walletIntro")}
      </p>
      <Button variant="secondary" size="sm" onClick={() => setIsOpen(true)}>
        {t("staking:exit.walletAction")}
      </Button>
      {isOpen && (
        <WalletExitDialog
          account={account}
          index={index}
          earliestPayoutMs={times.earliestPayoutMs}
          onClose={close}
          onSent={() => {
            close();
            setSentIndex(index);
          }}
        />
      )}
    </div>
  );
}
