import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  CredentialType,
  Liveness,
  ValidatorState,
  type ValidatorSnapshot,
} from "@/entities/validator";
import { ValidatorHero } from "./validator-hero.component";
import { ValidatorWarnings } from "./validator-warnings.component";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}(${Object.values(options).join("|")})` : key,
    i18n: { language: "en" },
  }),
}));

const EJECTION_GWEI = "16000000000";

const ATTESTED: ValidatorSnapshot["performance"] = {
  epochs: [
    { epoch: 259, rewardGwei: 1_150_167n, isMissed: false },
    { epoch: 258, rewardGwei: 1_150_167n, isMissed: false },
  ],
  missedCount: 0,
  totalRewardGwei: 2_300_334n,
  idealRewardGwei: 1_150_167n,
};

function snapshot(
  view: Partial<ValidatorSnapshot["view"]>,
  performance?: ValidatorSnapshot["performance"],
): ValidatorSnapshot {
  return {
    view: {
      index: "58",
      pubkey: `0x${"ab".repeat(48)}`,
      state: ValidatorState.ACTIVE,
      credentialType: CredentialType.EXECUTION,
      balanceGwei: 32_000_000_000n,
      effectiveBalanceGwei: 32_000_000_000n,
      liveness: Liveness.ONLINE,
      isLowBalance: false,
      ...view,
    },
    performance: performance ?? {
      epochs: [
        { epoch: 259, rewardGwei: -8n, isMissed: true },
        { epoch: 258, rewardGwei: -8n, isMissed: true },
      ],
      missedCount: 2,
      totalRewardGwei: -16n,
      idealRewardGwei: 10n,
    },
    activationEpoch: "0",
    exitEpoch: null,
    withdrawableEpoch: null,
    withdrawalAddress: null,
  };
}

const warnings = (
  view: Partial<ValidatorSnapshot["view"]>,
  performance: ValidatorSnapshot["performance"] = ATTESTED,
): string =>
  renderToStaticMarkup(
    <ValidatorWarnings
      snapshot={snapshot(view, performance)}
      ejectionBalanceGwei={EJECTION_GWEI}
      onSwitchToDelegation={() => {}}
    />,
  );

describe("ValidatorWarnings", () => {
  it("shows nothing for a healthy 0x01 validator", () => {
    expect(warnings({})).toBe("");
  });

  it("shows the offline impact for validator 58 in the warning tone", () => {
    const html = warnings(
      { liveness: Liveness.OFFLINE },
      snapshot({}).performance,
    );

    expect(html).toContain("staking:validator.offlineTitle");
    expect(html).toContain("staking:validator.offlineBody(2|2|");
    expect(html).toContain("bg-amber-50");
  });

  it("shows the banner for missed attestations even while liveness is true", () => {
    const html = warnings({}, snapshot({}).performance);

    expect(html).toContain("staking:validator.offlineTitle");
  });

  it("keeps a small loss visible instead of rounding it to 0.00", () => {
    const html = warnings(
      { liveness: Liveness.OFFLINE },
      {
        epochs: [{ epoch: 365, rewardGwei: -894_420n, isMissed: true }],
        missedCount: 1,
        totalRewardGwei: -894_420n,
        idealRewardGwei: null,
      },
    );

    expect(html).toContain("staking:validator.offlineBody(1|1|0.000894)");
  });

  it("warns about a low balance with the chain's ejection limit", () => {
    expect(warnings({ isLowBalance: true })).toContain(
      "staking:validator.lowBody(16.00)",
    );
  });

  it("explains 0x02 credentials (validators 60–63)", () => {
    expect(warnings({ credentialType: CredentialType.COMPOUNDING })).toContain(
      "staking:validator.compoundingTitle",
    );
  });

  it("flags slashed and ejected validators", () => {
    expect(warnings({ state: ValidatorState.SLASHED })).toContain(
      "staking:validator.slashedTitle",
    );
    expect(warnings({ state: ValidatorState.EJECTED })).toContain(
      "staking:validator.ejectedTitle",
    );
  });
});

const hero = (
  view: Partial<ValidatorSnapshot["view"]>,
  performance?: ValidatorSnapshot["performance"],
): string =>
  renderToStaticMarkup(
    <ValidatorHero snapshot={snapshot(view, performance)} />,
  );

describe("ValidatorHero", () => {
  it("shows when the validator leaves only once the chain says so", () => {
    const times = {
      canExit: true,
      earliestExitMs: 0,
      earliestPayoutMs: 0,
      exitMs: Date.UTC(2027, 0, 5, 12),
      withdrawableMs: null,
    };
    const html = renderToStaticMarkup(
      <ValidatorHero snapshot={snapshot({}, ATTESTED)} times={times} />,
    );

    expect(html).toContain("staking:validator.exitAt");
    expect(html).toContain("2027");
    expect(html).not.toContain("staking:validator.withdrawableAt");
  });

  it("shows an active, online validator as Active", () => {
    const html = hero({}, ATTESTED);

    expect(html).toContain("staking:validator.state.active<");
    expect(html).not.toContain("staking:validator.offlineFor");
    expect(html).not.toContain("from-amber-950");
  });

  it("shows an active validator that is not live as Active · Offline", () => {
    const html = hero({ liveness: Liveness.OFFLINE });

    expect(html).toContain("staking:validator.state.activeOffline");
    expect(html).toContain("staking:validator.offlineFor(2)");
    expect(html).toContain("from-amber-950");
  });

  it("treats missed attestations as offline even while liveness is true", () => {
    expect(hero({})).toContain("staking:validator.state.activeOffline");
  });

  it("hides the missed-epochs count when none were missed yet", () => {
    const html = hero({ liveness: Liveness.OFFLINE }, ATTESTED);

    expect(html).toContain("staking:validator.state.activeOffline");
    expect(html).not.toContain("staking:validator.offlineFor");
  });

  it("shows exiting and slashed validators by their state", () => {
    expect(hero({ state: ValidatorState.EXITING }, ATTESTED)).toContain(
      "staking:validator.state.exiting<",
    );
    expect(
      hero({ state: ValidatorState.SLASHED, liveness: Liveness.UNKNOWN }),
    ).toContain("staking:validator.state.slashed<");
  });
});
