import { verifyPassword } from "@/entities/wallet";
import { PoolError, type PoolErrorName } from "@/entities/staking-pool";
import { getSetting } from "@/shared/api";

export type WriteOutcome =
  | { readonly isOk: true }
  | {
      readonly isOk: false;
      readonly field: "password" | "general";
      /** The key under staking:errors. */
      readonly code: WriteErrorCode;
      /** The original text of an unexpected failure. */
      readonly detail?: string;
    };

export type WriteErrorCode =
  PoolErrorName | "wrongPassword" | "noWallet" | "unexpected";

/**
 * Every staking write asks for the wallet password first, as a send does.
 * The mock service then only changes its in-memory state: nothing is signed
 * and no transaction is sent to any chain.
 * @param password - What the user typed.
 * @param write - The service call to run once the password is right.
 * @returns Ok, or where to show what went wrong.
 */
export async function confirmAndWrite(
  password: string,
  write: () => Promise<unknown>,
): Promise<WriteOutcome> {
  const payload = await getSetting<string | null>("encryptedPayload");
  if (!payload) return { isOk: false, field: "general", code: "noWallet" };
  if (!(await verifyPassword(payload, password))) {
    return { isOk: false, field: "password", code: "wrongPassword" };
  }
  try {
    await write();
    return { isOk: true };
  } catch (err) {
    if (err instanceof PoolError) {
      return { isOk: false, field: "general", code: err.errorName };
    }
    return {
      isOk: false,
      field: "general",
      code: "unexpected",
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}
