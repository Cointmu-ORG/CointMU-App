import {
  DEPOSIT_CMU,
  type PreparedDeposit,
} from "../../bridge/validator-deposit";
import { confirmBox } from "../app/confirmBox";
import { getShellText } from "../app/shellText";

/**
 * The main-process confirmation before a deposit (design 7.1). The labels
 * come from the locale text, the facts only from main, so a compromised
 * renderer cannot hide what is sent.
 * @param deposit - The prepared deposit the wallet signed.
 * @returns Whether the user confirmed.
 */
export async function confirmDeposit(
  deposit: PreparedDeposit,
): Promise<boolean> {
  const text = getShellText();
  const { transaction, pubkey, withdrawalAddress, kind } = deposit;
  return confirmBox({
    title: text.depositTitle,
    message: text.depositMessage,
    detail: [
      text.depositDetail,
      "",
      `${DEPOSIT_CMU} CMU → ${transaction.to}`,
      `${text.depositWithdrawal}: ${withdrawalAddress} (${kind})`,
      `${text.depositKey}: ${pubkey}`,
    ],
    confirm: text.depositConfirm,
    cancel: text.depositCancel,
  });
}
