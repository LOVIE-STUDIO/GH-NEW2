import { describe, expect, it } from "vitest";
import {
  aiGateOpen,
  assembleEventDebrief,
  toAiPlays,
} from "./learnEvent";

describe("learnEvent debrief assembly helpers", () => {
  it("closes the AI gate at reliability 94 and opens it at 95", () => {
    expect(aiGateOpen({ reliability: 94, validated: true, retiredAt: null })).toBe(false);
    expect(aiGateOpen({ reliability: 95, validated: true, retiredAt: null })).toBe(true);
  });

  it("closes the AI gate for retired or non-validated events", () => {
    expect(aiGateOpen({ reliability: 100, validated: true, retiredAt: "2026-01-01" })).toBe(false);
    expect(aiGateOpen({ reliability: 100, validated: false, retiredAt: null })).toBe(false);
  });

  it("trims AI reasoning and never exposes raw response fields", () => {
    const rows = [
      {
        modelDisplayName: "Model A",
        guessYear: 1901,
        distanceKm: 12.5,
        yearDiff: 3,
        hintsOff: true,
        reasoning: ` ${"r".repeat(700)} `,
        raw_llm_response: { hidden: true },
        structured_payload: { hidden: true },
      },
    ];
    const out = toAiPlays(rows);
    expect(out).toHaveLength(1);
    expect(out[0].reasoning).toHaveLength(600);
    expect(out[0].reasoning).not.toMatch(/^\s/);
    expect(Object.keys(out[0]).sort()).toEqual([
      "distanceKm",
      "guessYear",
      "hintsOff",
      "modelDisplayName",
      "reasoning",
      "yearDiff",
    ].sort());
    expect(JSON.stringify(out[0])).not.toContain("raw_llm_response");
    expect(JSON.stringify(out[0])).not.toContain("structured_payload");
  });

  it("assembles analysis, hint review, others, AI plays and difficulty into one debrief", () => {
    const out = assembleEventDebrief({
      eventYear: 1900,
      eventLat: 10,
      eventLng: 20,
      eventContinent: "Europe",
      referenceYear: 2025,
      guessYear: 1900,
      guessLat: 10,
      guessLng: 20,
      guessContinent: "Europe",
      penaltyWhenRate: 0,
      penaltyWhereRate: 0,
      hints: [
        { id: "h1", tier: 1, type: "when", content: "century", used: false },
      ],
      othersRows: Array.from({ length: 10 }, (_, i) => ({ yearError: i, distanceKm: i * 10 })),
      ai: [
        {
          modelDisplayName: "Model A",
          guessYear: 1901,
          distanceKm: 12,
          yearDiff: 1,
          hintsOff: true,
          reasoning: "reasoning",
        },
      ],
      aiDifficulty: 6.5,
    });

    expect(out.analysis?.direction).toBe("exact");
    expect(out.hints).toHaveLength(1);
    expect(out.others?.sampleSize).toBe(10);
    expect(out.ai?.[0]?.modelDisplayName).toBe("Model A");
    expect(out.aiDifficulty).toBe(6.5);
  });
});
