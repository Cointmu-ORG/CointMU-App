/**
 * Validator keys on pinned ChainSafe and Lodestar packages
 * (docs/node-architecture-2.0.md 3.1, O1). Main process only; nothing here
 * writes to disk or logs key material.
 */
export {
  buildDepositData,
  type DepositDataJson,
  type DepositInput,
  MIN_ACTIVATION_BALANCE_GWEI,
  WithdrawalPrefix,
  withdrawalCredentials,
} from "./depositData";
export {
  createVerifiedKeystore,
  decryptKeystore,
  KEYSTORE_SCRYPT_PARAMS,
  type KeystoreInput,
  publicKeyOf,
} from "./keystore";
export {
  deriveSigningKey,
  generateValidatorMnemonic,
  signingKeyPath,
} from "./mnemonic";
export {
  computeDomain,
  computeSigningRoot,
  DOMAIN_DEPOSIT,
  ZERO_ROOT,
} from "./signingDomain";
export { ValidatorKeyError, ValidatorKeyErrorCode } from "./validatorKeyError";
