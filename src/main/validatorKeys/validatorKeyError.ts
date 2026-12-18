import { ValidatorKeyErrorCode } from "../../bridge/validator-keys";

export { ValidatorKeyErrorCode };

/** A validator key failure; `code` says which. */
export class ValidatorKeyError extends Error {
  readonly code: ValidatorKeyErrorCode;

  constructor(code: ValidatorKeyErrorCode, message: string) {
    super(message);
    this.name = "ValidatorKeyError";
    this.code = code;
  }
}
