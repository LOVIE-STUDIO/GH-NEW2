import { describe, expect, it } from "vitest";
import { chronoNegativeAppend, decideChronoGate } from "./chronoGate";

describe("chronoGate", () => {
  it("holds only when two independent models flag the same category", () => {
    const finding = { text: "car", anachronism_text: "car", element_category: "vehicles" as const, confidence: 0.9 };
    const result = decideChronoGate([
      { modelId: "a/model", findings: [finding] },
      { modelId: "b/model", findings: [finding] },
    ]);
    expect(result.held).toBe(true);
    expect(result.heldCategories).toEqual(["vehicles"]);
  });
  it("does not hold when category evidence is not independent", () => {
    const finding = { text: "car", anachronism_text: "car", element_category: "vehicles" as const, confidence: 0.9 };
    const result = decideChronoGate([
      { modelId: "a/model", findings: [finding] },
      { modelId: "b/model", findings: [] },
    ]);
    expect(result.held).toBe(false);
    expect(result.clean).toBe(true);
  });
  it("requires at least two successful models for clean", () => {
    const result = decideChronoGate([{ modelId: "a/model", findings: [] }]);
    expect(result.clean).toBe(false);
    expect(result.reasons).toContain("chrono_independent_models_1_below_2");
  });
  it("appends categories to negative prompts without duplicating", () => {
    expect(chronoNegativeAppend("text, modern objects", ["power_lines"])).toContain("anachronistic power lines");
    expect(chronoNegativeAppend("modern objects", ["modern objects"])).toBe("modern objects");
  });
});
