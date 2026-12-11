import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { TokenIcon } from "@/features/wallet";
import { CustomDropdown, PrivateAmount } from "@/shared/ui";
import { assetLabel, formatAssetAmount } from "../lib/wallet-assets.util";
import {
  NATIVE_ASSET_ADDRESS,
  type WalletAsset,
} from "../model/wallet-asset.types";

interface SendAssetPickerProps {
  readonly options: WalletAsset[];
  readonly selected: WalletAsset | null;
  readonly isDisabled: boolean;
  readonly onSelect: (asset: WalletAsset) => void;
}

/**
 * The asset to send, and its available balance.
 * @param props - The sendable assets, the selected one, and the handler.
 * @returns The asset field.
 */
export function SendAssetPicker({
  options,
  selected,
  isDisabled,
  onSelect,
}: SendAssetPickerProps): JSX.Element {
  const { t } = useTranslation();
  return (
    <div>
      <label className="block text-xs font-bold text-slate-700 dark:text-gray-200 mb-2">
        {t("wallet:modals.send.assetLabel")}
      </label>
      <div className="relative">
        <CustomDropdown<WalletAsset>
          options={options}
          selected={selected}
          onSelect={onSelect}
          disabled={isDisabled}
          getSearchLabel={(option) => `${option.symbol} ${option.name}`}
          renderSelected={(current) => (
            <>
              <TokenIcon
                address={current?.address ?? NATIVE_ASSET_ADDRESS}
                symbol={current?.symbol ?? ""}
                size="sm"
              />
              <span className="truncate">
                {current
                  ? assetLabel(current)
                  : t("wallet:modals.send.selectToken")}
              </span>
              {current && (
                <span className="text-slate-400 dark:text-gray-400 font-normal truncate">
                  {current.name}
                </span>
              )}
            </>
          )}
          renderOption={(option) => (
            <>
              <TokenIcon
                address={option.address}
                symbol={option.symbol}
                size="sm"
              />
              <span className="truncate">{assetLabel(option)}</span>
              <span className="ml-auto pl-3 font-mono text-xs text-slate-500 dark:text-gray-400 whitespace-nowrap">
                <PrivateAmount>
                  {formatAssetAmount(option.balance, option.decimals)}
                </PrivateAmount>
              </span>
            </>
          )}
        />
      </div>

      <div className="flex items-center justify-between mt-1.5 px-1">
        <span className="text-xs text-slate-400 dark:text-gray-400">
          {t("wallet:modals.send.availableBalance")}
        </span>
        <span className="text-xs font-mono font-semibold text-slate-600 dark:text-gray-300">
          <PrivateAmount>
            {selected
              ? formatAssetAmount(selected.balance, selected.decimals)
              : "..."}
          </PrivateAmount>{" "}
          {selected ? assetLabel(selected) : ""}
        </span>
      </div>
    </div>
  );
}
