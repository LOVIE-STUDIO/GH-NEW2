import { describe, expect, it } from "vitest";
import { TIER_PENALTY_RATE } from "./hintPenalties";

type HintCostLabelModule = typeof import("./hintCostLabel");

async function loadHintCostLabelModule(): Promise<HintCostLabelModule | null> {
  try {
    const modulePath = "./hintCostLabel";
    return await import(modulePath);
  } catch {
    return null;
  }
}

function currentLegacyLabel(cost: number): string {
  return `−${cost}%`;
}

describe("hintCostLabel legacy characterization", () => {
  it.each([
    [1, "−30%"],
    [2, "−20%"],
    [3, "−50%"],
    [4, "−40%"],
    [5, "−50%"],
  ] as const)("tier %i legacy label is the exact current string %s", async (tier, expected) => {
    const mod = await loadHintCostLabelModule();
    const cost = TIER_PENALTY_RATE[tier];
    const actual = mod
      ? mod.formatHintCostLabel(cost, "legacy", true)
      : currentLegacyLabel(cost);
    expect(actual).toBe(expected);
  });
});

describe("hintCostLabel upto mode", () => {
  it("uses the up-to form only for a discounted cost", async () => {
    const mod = await loadHintCostLabelModule();
    expect(mod, "src/core/hintCostLabel.ts must exist").not.toBeNull();
    expect(mod!.formatHintCostLabel(20, "upto", true)).toBe("up to −20%");
    expect(mod!.formatHintCostLabel(20, "upto", false)).toBe("−20%");
  });

  it("uses the exact form in legacy mode even for a discounted cost", async () => {
    const mod = await loadHintCostLabelModule();
    expect(mod, "src/core/hintCostLabel.ts must exist").not.toBeNull();
    expect(mod!.formatHintCostLabel(50, "legacy", true)).toBe("−50%");
  });

  it("accepts a localized up-to template", async () => {
    const mod = await loadHintCostLabelModule();
    expect(mod, "src/core/hintCostLabel.ts must exist").not.toBeNull();
    expect(mod!.formatHintCostLabel(40, "upto", true, "jusqu’à")).toBe("jusqu’à −40%");
  });
});
