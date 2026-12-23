import { formatEther } from "ethers";
import { confirmBox } from "../app/confirmBox";
import { getShellText } from "../app/shellText";
import type { ExitSubject } from "./exitSubject";

/**
 * The main-process confirmation before an exit (design 7.1); the facts come
 * only from main.
 * @param subject - The validator that exits.
 * @param feeWei - What the wallet pays the contract; null when the validator
 *   key signs.
 * @returns Whether the user confirmed.
 */
export function confirmExit(
  { index, pubkey, withdrawalAddress }: ExitSubject,
  feeWei: string | null,
): Promise<boolean> {
  const text = getShellText();
  return confirmBox({
    title: text.exitTitle,
    message: text.exitMessage,
    detail: [
      text.exitDetail,
      "",
      `${text.exitIndex}: ${index}`,
      `${text.depositKey}: ${pubkey}`,
      `${text.depositWithdrawal}: ${withdrawalAddress ?? "--"}`,
      ...(feeWei === null
        ? []
        : [`${text.exitFee}: ${formatEther(feeWei)} CMU`]),
    ],
    confirm: text.exitConfirm,
    cancel: text.depositCancel,
  });
}
