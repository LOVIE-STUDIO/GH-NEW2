import { describe, expect, it } from "vitest";
import { buildEvidenceCorpus, quoteExistsInEvidence, validateNarrationDraft, type EvidencePack, type NarrationDraft } from "./narrationGrounding";
import { mergeWithDeterministicAnchors } from "./hintAnchors";

const pack: EvidencePack = {
  title: "Moon landing",
  year: 1969,
  eventDate: "1969-07-20T20:17:00Z",
  locationName: "Sea of Tranquility",
  country: "Moon",
  continent: "Oceania",
  statementExcerpt: "Apollo 11 landed at the Sea of Tranquility on 20 July 1969.",
  extracts: { en: "Apollo 11 was the spaceflight that first landed humans on the Moon. Neil Armstrong and Buzz Aldrin landed the Lunar Module Eagle at the Sea of Tranquility on 20 July 1969." },
};
function hints() {
  const generated = [
    { tier: 2, type: "when" as const, content: "Seven years after the first crewed orbital flight", metadata: null },
    { tier: 2, type: "where" as const, content: "20 km from the Apollo 11 landing region", metadata: { km: 20 } },
    { tier: 4, type: "when" as const, content: "During the Apollo 11 mission", metadata: null },
    { tier: 4, type: "where" as const, content: "Near the Sea of Tranquility", metadata: null },
    { tier: 5, type: "when" as const, content: "lunar module, space suits, airless terrain", metadata: null },
    { tier: 5, type: "where" as const, content: "grey dust, distant horizon, lunar module", metadata: null },
  ];
  return mergeWithDeterministicAnchors(generated, { year: 1969, continent: "Oceania", locationName: "Sea of Tranquility", country: "Moon" });
}
function draft(description: string, imagePrompt = "Documentary photograph of Moon landing, 1969, Sea of Tranquility. Visible evidence-only details: Apollo 11 lunar module and grey dust."): NarrationDraft {
  return { description, hints: hints(), imagePrompt, negativePrompt: "readable text, signage, logos, flags, insignia, watermark, signature, modern objects, anachronistic clothing", theme: "space", category: "science" };
}
const goodDescription = "Apollo 11 was the spaceflight that first landed humans on the Moon in 1969. Neil Armstrong and Buzz Aldrin landed the Lunar Module Eagle at the Sea of Tranquility on 20 July 1969. The mission became a defining moment in space exploration and demonstrated a new level of crewed flight for people around the world during a decisive era worldwide.";

describe("narrationGrounding", () => {
  it("accepts a draft whose proper nouns, dates, numbers, hints and image prompt occur in evidence", () => {
    const result = validateNarrationDraft(draft(goodDescription), pack);
    expect(result.reasons).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.descriptionWords).toBeGreaterThanOrEqual(60);
    expect(result.descriptionWords).toBeLessThanOrEqual(90);
  });
  it("rejects an invented proper noun with a mechanical reason code", () => {
    const result = validateNarrationDraft(draft(goodDescription.replace("Neil Armstrong", "Zxqvian Falseperson")), pack);
    expect(result.ok).toBe(false);
    expect(result.reasons.some((r) => r.includes("grounding_missing_proper_noun") && r.includes("Zxqvian"))).toBe(true);
  });
  it("rejects a wrong year number", () => {
    const result = validateNarrationDraft(draft(goodDescription.replace("1969. Neil", "1976. Neil")), pack);
    expect(result.ok).toBe(false);
    expect(result.reasons.some((r) => r.startsWith("grounding_missing_number:description:1976"))).toBe(true);
  });
  it("rejects out-of-range descriptions and missing negative constraints", () => {
    const result = validateNarrationDraft({ ...draft("Apollo 11 landed."), negativePrompt: "" }, pack);
    expect(result.ok).toBe(false);
    expect(result.reasons.some((r) => r.startsWith("description_word_count_") && r.endsWith("_outside_60_90"))).toBe(true);
    expect(result.reasons).toContain("negative_prompt_empty");
  });
  it("quote-exists requires a verbatim passage of at least four normalized words", () => {
    const corpus = buildEvidenceCorpus(pack);
    expect(quoteExistsInEvidence("landed humans on the Moon", corpus)).toBe(true);
    expect(quoteExistsInEvidence("humans landed Mars", corpus)).toBe(false);
    expect(quoteExistsInEvidence("the Moon", corpus)).toBe(false);
  });
});
