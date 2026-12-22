import { formatEther, Interface } from "ethers";
import type { TFunction } from "i18next";
import {
  DEPOSIT_FUNCTION,
  type PreparedDeposit,
} from "@bridge/validator-deposit";
import type { DerivedAccount } from "@/entities/account";
import { NATIVE_ASSET_ADDRESS, type SendSummary } from "@/features/wallet";

const DEPOSIT_ABI = new Interface([DEPOSIT_FUNCTION]);

/**
 * The review of a deposit. Every field is decoded from the call data the
 * wallet signs, not taken from what was asked for.
 * @param deposit - What main prepared.
 * @param account - The paying account.
 * @param feeCmu - The highest fee.
 * @param t - The translator.
 * @returns The confirm dialog's summary.
 */
export function depositSummary(
  { transaction }: PreparedDeposit,
  account: DerivedAccount,
  feeCmu: string,
  t: TFunction,
): SendSummary {
  const [pubkey, credentials, signature, root] = DEPOSIT_ABI.decodeFunctionData(
    "deposit",
    transaction.data,
  ).toArray() as string[];
  return {
    fromLabel: account.label,
    fromAddress: account.address,
    toAddress: transaction.to,
    toName: t("staking:validatorDeposit.contract"),
    amount: formatEther(transaction.value).replace(/\.0$/, ""),
    symbol: "CMU",
    tokenAddress: NATIVE_ASSET_ADDRESS,
    feeCmu,
    isNative: true,
    details: [
      { label: t("staking:validatorDeposit.fieldKey"), value: pubkey },
      {
        label: t("staking:validatorDeposit.fieldCredentials"),
        value: credentials,
      },
      { label: t("staking:validatorDeposit.fieldSignature"), value: signature },
      { label: t("staking:validatorDeposit.fieldRoot"), value: root },
    ],
  };
}
