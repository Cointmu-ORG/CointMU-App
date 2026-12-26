// @vitest-environment jsdom
import { Interface } from "ethers";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEPOSIT_FUNCTION,
  type DepositState,
  type PreparedDeposit,
  type ValidatorDepositApi,
} from "@bridge/validator-deposit";
import type { SendConfirmResult, SendSummary } from "@/features/wallet";
import { useAppStore } from "@/shared/model";
import { ValidatorDeposit } from "./validator-deposit.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}(${Object.values(options).join("|")})` : key,
  }),
}));

type Confirm = (password: string) => Promise<SendConfirmResult>;

const wallet = vi.hoisted(() => ({
  approve: vi.fn(),
  quote: vi.fn(),
  sign: vi.fn(),
  announceReceipt: vi.fn(),
  shown: {} as { summary: SendSummary; confirm: Confirm; back: () => void },
}));
vi.mock("@/features/wallet", () => ({
  NATIVE_ASSET_ADDRESS: "native",
  SendConfirmModal: (props: {
    summary: SendSummary;
    onConfirm: Confirm;
    onBack: () => void;
  }) => {
    wallet.shown = {
      summary: props.summary,
      confirm: props.onConfirm,
      back: props.onBack,
    };
    return "confirm-step";
  },
  announceReceipt: wallet.announceReceipt,
  parseTransferError: (error: Error) => error.message,
  quoteContractCall: wallet.quote,
  sendFailure: (message: string, field = "general") => ({
    isOk: false,
    field,
    message,
  }),
  signContractCall: wallet.sign,
  useApproveSend: () => wallet.approve,
  usePasswordRequired: () => true,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const ACCOUNT = {
  index: 0,
  address: "0x1111111111111111111111111111111111111111",
  label: "Main wallet",
};
const PUBKEY = `0x${"ab".repeat(48)}`;
const CREDENTIALS = `0x01${"00".repeat(11)}${"11".repeat(20)}`;
const SIGNATURE = `0x${"cd".repeat(96)}`;
const ROOT = `0x${"ef".repeat(32)}`;
const PREPARED: PreparedDeposit = {
  pubkey: PUBKEY,
  kind: "0x01",
  withdrawalAddress: ACCOUNT.address,
  transaction: {
    to: `0x${"22".repeat(20)}`,
    value: "32000000000000000000",
    data: new Interface([DEPOSIT_FUNCTION]).encodeFunctionData("deposit", [
      PUBKEY,
      CREDENTIALS,
      SIGNATURE,
      ROOT,
    ]),
  },
};
const QUOTE = {
  gasLimit: 80_000n,
  gasPriceHex: "0x1",
  feeCmu: "0.00100000",
  isAffordable: true,
};
const ok = <T,>(value: T) => ({ ok: true as const, value });

describe("ValidatorDeposit", () => {
  let host: HTMLDivElement;
  let root: Root;
  let api: { [K in keyof ValidatorDepositApi]: ReturnType<typeof vi.fn> };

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
  const type = (value: string): Promise<void> =>
    act(async () => {
      const input = host.querySelector<HTMLInputElement>('input[type="text"]')!;
      const proto = HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const render = async (
    state: DepositState = "not-sent",
    account: typeof ACCOUNT | null = ACCOUNT,
  ): Promise<void> => {
    api.getState.mockResolvedValue(ok(state));
    await act(async () =>
      root.render(
        <ValidatorDeposit account={account ?? undefined} ejectionCmu="16" />,
      ),
    );
  };
  const openReview = async (): Promise<void> => {
    await render();
    await click("staking:validatorDeposit.action(32)");
    await type("32");
    await click("staking:validatorDeposit.review");
  };

  beforeEach(() => {
    vi.clearAllMocks();
    api = {
      getState: vi.fn(),
      prepare: vi.fn().mockResolvedValue(ok(PREPARED)),
      submit: vi.fn().mockResolvedValue(ok("0xhash")),
      cancel: vi.fn().mockResolvedValue(ok(undefined)),
    };
    window.api = { validatorDeposit: api } as unknown as Window["api"];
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

  it.each(["pending", "included"] as const)(
    "offers no second deposit while one is %s",
    async (state) => {
      await render(state);

      expect(text()).toContain(`validatorDeposit.state.${state}.title`);
      expect(host.querySelector("button")).toBeNull();
    },
  );

  it("keeps reading a pending deposit until it is included", async () => {
    vi.useFakeTimers();
    try {
      await render("pending");
      api.getState.mockResolvedValue(ok("included"));
      await act(async () => vi.advanceTimersByTimeAsync(12_000));
      expect(text()).toContain("validatorDeposit.state.included.title");

      const reads = api.getState.mock.calls.length;
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      expect(api.getState).toHaveBeenCalledTimes(reads);
    } finally {
      vi.useRealTimers();
    }
  });

  it("needs a wallet account", async () => {
    await render("not-sent", null);

    expect(text()).toContain("validatorDeposit.noAccount");
    expect(button("staking:validatorDeposit.action(32)").disabled).toBe(true);
  });

  it("shows every warning and the offline penalty", async () => {
    await render();
    await click("staking:validatorDeposit.action(32)");

    for (const id of ["irreversible", "locked", "online", "slashing"])
      expect(text()).toContain(`validatorDeposit.warn.${id}`);
    expect(text()).toContain("staking:beta.body");
    expect(text()).toContain("validatorDeposit.offlineBody(16)");
    expect(text()).toContain(ACCOUNT.address);
  });

  it.each(["", "3", "32.0", "320", "32 CMU"])(
    "does not go on with the typed amount %j",
    async (amount) => {
      await render();
      await click("staking:validatorDeposit.action(32)");
      await type(amount);

      expect(button("staking:validatorDeposit.review").disabled).toBe(true);
      await act(async () => host.querySelector("form")!.requestSubmit());
      expect(api.prepare).not.toHaveBeenCalled();
    },
  );

  it("asks for 0x01 unless compounding is chosen under Advanced", async () => {
    await openReview();
    expect(api.prepare).toHaveBeenLastCalledWith("0x01");

    await act(async () => wallet.shown.back());
    const box = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(box.closest("details")).not.toBeNull();
    await act(async () => box.click());
    await click("staking:validatorDeposit.review");
    expect(api.prepare).toHaveBeenLastCalledWith("0x02");
  });

  it("reviews the fields decoded from the call data", async () => {
    await openReview();

    expect(wallet.shown.summary).toMatchObject({
      amount: "32",
      toAddress: PREPARED.transaction.to,
      fromAddress: ACCOUNT.address,
      feeCmu: QUOTE.feeCmu,
    });
    expect(wallet.shown.summary.details?.map(({ value }) => value)).toEqual([
      PUBKEY,
      CREDENTIALS,
      SIGNATURE,
      ROOT,
    ]);
  });

  it("signs what was reviewed, sends it and lists it as pending", async () => {
    await openReview();
    let result: SendConfirmResult | undefined;
    await act(async () => {
      result = await wallet.shown.confirm("pw");
    });

    expect(result).toEqual({ isOk: true });
    expect(wallet.approve).toHaveBeenCalledWith(ACCOUNT, "pw");
    const call = {
      to: PREPARED.transaction.to,
      value: 32_000_000_000_000_000_000n,
      data: PREPARED.transaction.data,
      gasLimit: 200_000n,
    };
    expect(wallet.quote).toHaveBeenCalledWith(ACCOUNT.address, call);
    expect(wallet.sign).toHaveBeenCalledWith("unlocked", call, QUOTE);
    expect(api.submit).toHaveBeenCalledWith("0x02signed");
    expect(useAppStore.getState().pendingTransactions).toMatchObject([
      { hash: "0xhash", amount: 32, to: PREPARED.transaction.to },
    ]);
    expect(wallet.announceReceipt).toHaveBeenCalledOnce();
    expect(text()).not.toContain("confirm-step");
  });

  it("stays on the review when main refuses, and lists nothing", async () => {
    api.submit.mockResolvedValue({ ok: false, code: "DEPOSIT_DECLINED" });
    await openReview();
    let result: SendConfirmResult | undefined;
    await act(async () => {
      result = await wallet.shown.confirm("pw");
    });

    expect(result).toMatchObject({
      isOk: false,
      message: "staking:keys.error.DEPOSIT_DECLINED",
    });
    expect(text()).toContain("confirm-step");
    expect(useAppStore.getState().pendingTransactions).toEqual([]);
  });

  it("does not sign when the two-server check stops the send", async () => {
    wallet.approve.mockResolvedValue({
      isOk: false,
      field: "general",
      message: "mismatch",
    });
    await openReview();
    await act(async () => void (await wallet.shown.confirm("pw")));

    expect(wallet.sign).not.toHaveBeenCalled();
    expect(api.submit).not.toHaveBeenCalled();
  });

  it.each([
    [
      "main refuses",
      () =>
        api.prepare.mockResolvedValue({ ok: false, code: "ALREADY_ON_CHAIN" }),
      "staking:keys.error.ALREADY_ON_CHAIN",
    ],
    [
      "the account cannot pay",
      () => wallet.quote.mockResolvedValue({ ...QUOTE, isAffordable: false }),
      "staking:validatorDeposit.insufficient(32)",
    ],
    [
      "the estimate fails",
      () => wallet.quote.mockRejectedValue(new Error("reverted")),
      "reverted",
    ],
    [
      "main prepared it for another account",
      () =>
        api.prepare.mockResolvedValue(
          ok({ ...PREPARED, withdrawalAddress: `0x${"33".repeat(20)}` }),
        ),
      "staking:validatorDeposit.accountChanged",
    ],
  ])("shows why when %s", async (_, arrange, message) => {
    arrange();
    await openReview();

    expect(host.querySelector('p[role="alert"]')?.textContent).toBe(message);
    expect(text()).not.toContain("confirm-step");
  });

  it("drops the prepared deposit when the dialog closes", async () => {
    await render();
    await click("staking:validatorDeposit.action(32)");
    await click("staking:keys.cancel");

    expect(api.cancel).toHaveBeenCalled();
  });
});
