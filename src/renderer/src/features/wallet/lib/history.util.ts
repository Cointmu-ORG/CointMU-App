import { HISTORY_FILTER_ALL, type HistoryFilter } from "@/shared/model";

interface OwnedWallet {
  address: string;
}

/**
 * Resolves the active history filter into the concrete list of lowercased wallet
 * addresses that history queries should target. The 'ALL' sentinel expands to
 * every owned address; a specific address resolves to just that address, but
 * falls back to all owned addresses when the selected wallet is no longer owned.
 * @param {any} filter - The active history filter ('ALL' or a specific address).
 * @param {any} accounts - The wallets currently owned by the user.
 * @returns {any} The lowercased addresses to aggregate history across.
 */
function resolveHistoryAddresses(
  filter: HistoryFilter,
  accounts: OwnedWallet[],
): string[] {
  const owned = accounts.map((account) => account.address.toLowerCase());
  if (filter === HISTORY_FILTER_ALL) {
    return owned;
  }
  const selected = filter.toLowerCase();
  return owned.includes(selected) ? [selected] : owned;
}

export { resolveHistoryAddresses };
