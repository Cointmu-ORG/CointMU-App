// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ValidatorExitApi } from "@bridge/validator-exit";
import type { ValidatorKeyInfo } from "@bridge/validator-keys";
import {
  CredentialType,
  Liveness,
  type StakingSnapshot,
  type ValidatorSnapshot,
  ValidatorState,
} from "@/entities/validator";
import type { SendConfirmResult, SendSummary } from "@/features/wallet";
import { useAppStore } from "@/shared/model";
import { KeyExit, WalletExit } from "../index";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}(${Object.values(options).join("|")})` : key,
    i18n: { language: "en" },
  }),
}));

type Confirm = (password: string) => Promise<SendConfirmResult>;

const wallet = vi.hoisted(() => ({
  approve: vi.fn(),
  quote: vi.fn(),
  sign: vi.fn(),
  shown: {} as { summary: SendSummary; confirm: Confirm },
}));
vi.mock("@/features/wallet", () => ({
  NATIVE_ASSET_ADDRESS: "native",
  SendConfirmModal: (props: { summary: SendSummary; onConfirm: Confirm }) => {
    wallet.shown = { summary: props.summary, confirm: props.onConfirm };
    return "confirm-step";
  },
  announceReceipt: vi.fn(),
  parseTransferError: (error: Error) => error.message,
  quoteContractCall: wallet.quote,
  sendFailure: (message: string) => ({
    isOk: false,
    field: "general",
    message,
  }),
  signContractCall: wallet.sign,
  useApproveSend: () => wallet.approve,
  usePasswordRequired: () => true,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const ACCOUNT = { index: 0, address: `0x${"Aa".repeat(20)}`, label: "Main" };
const PUBKEY = `0x${"ab".repeat(48)}`;
const CURRENT_EPOCH = 300;
const READ_AT = Date.UTC(2027, 0, 5, 12);
const KEY: ValidatorKeyInfo = {
  pubkey: PUBKEY,
  origin: "created",
  state: "active-here",
  passwordStorage: "safe-storage",
  slashingProtection: "new-key",
  exitSentAtMs: null,
};
const PREPARED = {
  index: "58",
  pubkey: PUBKEY,
  withdrawalAddress: ACCOUNT.address,
  transaction: {
    to: `0x${"22".repeat(20)}`,
    value: "1",
    data: `${PUBKEY}0000000000000000`,
  },
};
const QUOTE = {
  gasLimit: 80_000n,
  gasPriceHex: "0x1",
  feeCmu: "0.00100000",
  isAffordable: true,
};
const ok = <T,>(value: T) => ({ ok: true as const, value });

function validator(
  state: ValidatorState = ValidatorState.ACTIVE,
  change: Partial<ValidatorSnapshot> = {},
): ValidatorSnapshot {
  return {
    view: {
      index: "58",
      pubkey: PUBKEY,
      state,
      credentialType: CredentialType.EXECUTION,
      balanceGwei: 32_000_000_000n,
      effectiveBalanceGwei: 32_000_000_000n,
      liveness: Liveness.ONLINE,
      isLowBalance: false,
    },
    performance: {
      epochs: [],
      missedCount: 0,
      totalRewardGwei: 0n,
      idealRewardGwei: null,
    },
    activationEpoch: "0",
    exitEpoch: null,
    withdrawableEpoch: null,
    withdrawalAddress: ACCOUNT.address.toLowerCase(),
    ...change,
  };
}

const staking = (shown: ValidatorSnapshot): StakingSnapshot => ({
  network: {
    spec: {
      slotDurationMs: 6000,
      slotsPerEpoch: 32,
      ejectionBalanceGwei: "16000000000",
      shardCommitteePeriod: 256,
      minWithdrawabilityDelay: 256,
    },
    head: {
      headSlot: CURRENT_EPOCH * 32,
      finalizedEpoch: 298,
      justifiedEpoch: 299,
      isSyncing: false,
      isOptimistic: false,
      isElOffline: false,
      syncDistance: 0,
    },
    currentEpoch: CURRENT_EPOCH,
  },
  validators: [shown],
  readAt: READ_AT,
});

describe("validator exit", () => {
  let host: HTMLDivElement;
  let root: Root;
  let api: { [K in keyof ValidatorExitApi]: ReturnType<typeof vi.fn> };
  const onChanged = vi.fn();

  const text = (): string => host.textContent ?? "";
  const button = (label: string): HTMLButtonElement => {
    const found = [...host.querySelectorAll("button")].find(
      (b) => b.textContent === label,
    );
    if (!found) throw new Error(`no button ${label} in: ${text()}`);
    return found;
  };
  const click = (label: string): Promise<void> =>
    act(async () => button(label).click());
  const submitForm = (): Promise<void> =>
    act(async () => host.querySelector("form")!.requestSubmit());
  const type = (value: string): Promise<void> =>
    act(async () => {
      const input = host.querySelector<HTMLInputElement>('input[type="text"]')!;
      const proto = HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const render = (node: ReactNode): Promise<void> =>
    act(async () => root.render(node));
  const renderKey = (
    shown = validator(),
    info: ValidatorKeyInfo = KEY,
  ): Promise<void> =>
    render(
      <KeyExit info={info} staking={staking(shown)} onChanged={onChanged} />,
    );
  const renderWallet = (
    shown = validator(),
    account: typeof ACCOUNT | undefined = ACCOUNT,
  ): Promise<void> =>
    render(
      <WalletExit
        account={account}
        validator={shown}
        staking={staking(shown)}
      />,
    );

  beforeEach(() => {
    vi.clearAllMocks();
    api = {
      submit: vi.fn().mockResolvedValue(ok(undefined)),
      prepareWallet: vi.fn().mockResolvedValue(ok(PREPARED)),
      submitWallet: vi.fn().mockResolvedValue(ok("0xhash")),
      cancelWallet: vi.fn().mockResolvedValue(ok(undefined)),
    };
    window.api = { validatorExit: api } as unknown as Window["api"];
    wallet.quote.mockResolvedValue(QUOTE);
    wallet.approve.mockResolvedValue({ isOk: true, wallet: "unlocked" });
    wallet.sign.mockResolvedValue("0x02signed");
    useAppStore.setState({
      pendingTransactions: [],
      fetchGlobalStats: vi.fn().mockResolvedValue(undefined),
    });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  describe("with the key", () => {
    it("shows every warning, then sends the typed index", async () => {
      await renderKey();
      await click("staking:exit.action");
      for (const id of ["irreversible", "online", "payout"])
        expect(text()).toContain(`staking:exit.warn.${id}`);

      await type("58");
      await submitForm();

      expect(api.submit).toHaveBeenCalledExactlyOnceWith("58");
      expect(onChanged).toHaveBeenCalledOnce();
      expect(host.querySelector('[role="dialog"]')).toBeNull();
    });

    it.each(["", "5", "580", "yes"])(
      "does not go on with the typed index %j",
      async (typed) => {
        await renderKey();
        await click("staking:exit.action");
        await type(typed);
        await submitForm();

        expect(host.querySelector<HTMLButtonElement>("[form]")?.disabled).toBe(
          true,
        );
        expect(api.submit).not.toHaveBeenCalled();
      },
    );

    it("stays open and says why when main refuses", async () => {
      api.submit.mockResolvedValue({ ok: false, code: "EXIT_REFUSED" });
      await renderKey();
      await click("staking:exit.action");
      await type("58");
      await submitForm();

      expect(host.querySelector('p[role="alert"]')?.textContent).toBe(
        "staking:keys.error.EXIT_REFUSED",
      );
      expect(onChanged).not.toHaveBeenCalled();
    });

    it("gives a young validator the time instead of a button", async () => {
      await renderKey(
        validator(ValidatorState.ACTIVE, { activationEpoch: "45" }),
      );

      expect(text()).toContain("staking:exit.tooEarly(Jan 5, 2027");
      expect(host.querySelector("button")).toBeNull();
    });

    it("lets a sent exit be sent again", async () => {
      await renderKey(validator(), { ...KEY, exitSentAtMs: READ_AT });

      expect(text()).toContain("staking:exit.sentBody(Jan 5, 2027");
      expect(button("staking:exit.again").disabled).toBe(false);
    });

    it("shows both dates while the validator leaves", async () => {
      await renderKey(
        validator(ValidatorState.EXITING, {
          exitEpoch: 305,
          withdrawableEpoch: 305 + 24 * 450,
        }),
      );

      expect(text()).toMatch(/exitingBody\(Jan 5, 2027.*\|Jan 29, 2027/);
      expect(host.querySelector("button")).toBeNull();
    });

    it.each([ValidatorState.PENDING, ValidatorState.WITHDRAWN])(
      "shows nothing for a %s validator",
      async (state) => {
        await renderKey(validator(state));

        expect(text()).toBe("");
      },
    );
  });

  describe("with the wallet", () => {
    const openReview = async (): Promise<void> => {
      await renderWallet();
      await click("staking:exit.walletAction");
      await type("58");
      await submitForm();
    };
    const confirm = async (): Promise<SendConfirmResult | undefined> => {
      let result: SendConfirmResult | undefined;
      await act(async () => {
        result = await wallet.shown.confirm("pw");
      });
      return result;
    };

    it("is there only for the wallet the balance goes to", async () => {
      await renderWallet();
      expect(text()).toContain("staking:exit.walletAction");

      await renderWallet(validator(), {
        ...ACCOUNT,
        address: `0x${"33".repeat(20)}`,
      });
      expect(text()).toBe("");
      await renderWallet(
        validator(ValidatorState.ACTIVE, { withdrawalAddress: null }),
      );
      expect(text()).toBe("");
    });

    it("is not there while the validator cannot exit", async () => {
      await renderWallet(validator(ValidatorState.EXITING));
      expect(text()).toBe("");
      await renderWallet(
        validator(ValidatorState.ACTIVE, { activationEpoch: "45" }),
      );
      expect(text()).toBe("");
    });

    it("signs what was reviewed, sends it and lists it", async () => {
      await openReview();
      expect(api.prepareWallet).toHaveBeenCalledWith("58");
      expect(wallet.shown.summary).toMatchObject({
        toAddress: PREPARED.transaction.to,
        amount: "0.000000000000000001",
      });
      expect(wallet.shown.summary.details?.map(({ value }) => value)).toEqual([
        "58",
        PUBKEY,
      ]);

      expect(await confirm()).toEqual({ isOk: true });
      const { to, data } = PREPARED.transaction;
      expect(wallet.sign).toHaveBeenCalledWith(
        "unlocked",
        { to, value: 1n, data },
        QUOTE,
      );
      expect(api.submitWallet).toHaveBeenCalledWith("0x02signed");
      expect(useAppStore.getState().pendingTransactions).toMatchObject([
        { hash: "0xhash" },
      ]);
      expect(text()).toContain("staking:exit.walletSentTitle");
      expect(text()).not.toContain("staking:exit.walletAction");
    });

    it("stays on the review when main refuses", async () => {
      api.submitWallet.mockResolvedValue({ ok: false, code: "EXIT_DECLINED" });
      await openReview();

      expect(await confirm()).toMatchObject({
        isOk: false,
        message: "staking:keys.error.EXIT_DECLINED",
      });
      expect(text()).toContain("confirm-step");
      expect(useAppStore.getState().pendingTransactions).toEqual([]);
    });

    it("does not sign what main prepared for another account", async () => {
      api.prepareWallet.mockResolvedValue(
        ok({ ...PREPARED, withdrawalAddress: `0x${"33".repeat(20)}` }),
      );
      await openReview();

      expect(host.querySelector('p[role="alert"]')?.textContent).toBe(
        "staking:validatorDeposit.accountChanged",
      );
      expect(wallet.quote).not.toHaveBeenCalled();
    });
  });
});
