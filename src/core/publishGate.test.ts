import { describe, expect, it } from "vitest";
import { evaluatePublishGate, eventSlugFor } from "./publishGate";

const hints = Array.from({ length: 5 }).flatMap((_, i) => [
  { tier: i + 1, type: "when" as const, content: `when ${i + 1}`, metadata: null },
  { tier: i + 1, type: "where" as const, content: `where ${i + 1}`, metadata: null },
]);
const verification = { verdict: "TRUE" as const, title_ok: true, year_ok: true, place_ok: true, n_sources: 2, independent_families: 2, sources: [], corrected: null };
const base = { status: "checked", factsLocked: true, panelPassed: true, negativeControlsClean: true, imageVariantCount: 2, chronoClean: true, imageHeld: false, hints, verification };

describe("publishGate", () => {
  it("would publish only a fully gated TRUE candidate with computable reliability", () => {
    const result = evaluatePublishGate(base);
    expect(result.wouldPublish).toBe(true);
    expect(result.reliability).toBe(95);
  });
  it("blocks non-TRUE blind verification", () => {
    const result = evaluatePublishGate({ ...base, verification: { ...verification, verdict: "WRONG_YEAR" as const, year_ok: false } });
    expect(result.wouldPublish).toBe(false);
    expect(result.reasons).toContain("blind_verdict_WRONG_YEAR_not_TRUE");
  });
  it("blocks missing facts lock, panel, chrono, images or held state", () => {
    const result = evaluatePublishGate({ ...base, factsLocked: false, panelPassed: false, chronoClean: false, imageVariantCount: 1, imageHeld: true });
    expect(result.wouldPublish).toBe(false);
    expect(result.reasons).toEqual(expect.arrayContaining(["facts_not_locked","panel_not_passed","image_variants_1_below_2","image_held","chrono_not_clean"]));
  });
  it("blocks fewer than two independent verification families", () => {
    const result = evaluatePublishGate({ ...base, verification: { ...verification, independent_families: 1 } });
    expect(result.wouldPublish).toBe(false);
    expect(result.reasons).toContain("blind_families_1_below_2");
  });
  it("builds signed-year slugs including BCE", () => {
    expect(eventSlugFor("Moon landing", 1969)).toBe("moon-landing-1969");
    expect(eventSlugFor("Assassination of Julius Caesar", -44)).toBe("assassination-of-julius-caesar-44bce");
  });
});
