/** What the confirm step shows; copied from the send form, read-only here. */
interface SendSummary {
  fromLabel: string;
  fromAddress: string;
  toAddress: string;
  /** The user's name for the recipient; a label only, never sent anywhere. */
  toName?: string;
  amount: string;
  symbol: string;
  tokenAddress: string;
  feeCmu: string;
  /** Native sends add the fee to the amount; token sends pay it in CMU. */
  isNative: boolean;
  /** The decoded fields of a contract call, in call order. */
  details?: readonly SendSummaryDetail[];
}

interface SendSummaryDetail {
  label: string;
  value: string;
}

/** Where a failed confirm shows its message: under the password, or above the buttons. */
type SendConfirmErrorField = "password" | "general";

interface SendConfirmFailure {
  isOk: false;
  field: SendConfirmErrorField;
  message: string;
}

type SendConfirmResult = { isOk: true } | SendConfirmFailure;

export type {
  SendSummary,
  SendSummaryDetail,
  SendConfirmErrorField,
  SendConfirmFailure,
  SendConfirmResult,
};
