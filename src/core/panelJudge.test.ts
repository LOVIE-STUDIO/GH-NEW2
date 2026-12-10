import { describe, expect, it } from "vitest";
import { buildEvidenceCorpus, type EvidencePack } from "./narrationGrounding";
import { buildNegativeControls, claimsFromNarration, falseCertifications, validatePanelVerdicts } from "./panelJudge";

const pack: EvidencePack = { title: "Moon landing", year: 1969, locationName: "Sea of Tranquility", continent: "Oceania", country: "Moon", extracts: { en: "Apollo 11 landed at the Sea of Tranquility on 20 July 1969. Neil Armstrong stepped onto the lunar surface." } };
const corpus = buildEvidenceCorpus(pack);

describe("panelJudge", () => {
  it("passes only when every claim is supported by a quote that exists verbatim", () => {
    const claims = claimsFromNarration("Apollo 11 landed at the Sea of Tranquility.", []);
    const validation = validatePanelVerdicts({ claims, rows: [{ claim_id: "d1", supported: true, quote: "Apollo 11 landed at the Sea of Tranquility" }], normalizedEvidence: corpus });
    expect(validation.pass).toBe(true);
  });
  it("fails a fabricated quote even when the judge says supported", () => {
    const claims = claimsFromNarration("Apollo 11 landed at the Sea of Tranquility.", []);
    const validation = validatePanelVerdicts({ claims, rows: [{ claim_id: "d1", supported: true, quote: "Apollo 11 launched from Mars" }], normalizedEvidence: corpus });
    expect(validation.pass).toBe(false);
    expect(validation.invalidQuotes).toBe(1);
  });
  it("fails incomplete panels and unsupported claims", () => {
    const claims = claimsFromNarration("Apollo 11 landed. Neil Armstrong stepped out.", []);
    const validation = validatePanelVerdicts({ claims, rows: [{ claim_id: "d1", supported: false, quote: "" }], normalizedEvidence: corpus });
    expect(validation.complete).toBe(false);
    expect(validation.unsupported).toBe(2);
    expect(validation.pass).toBe(false);
  });
  it("builds exactly 12 negative controls and detects false certification", () => {
    const controls = buildNegativeControls({ title: "Moon landing", year: 1969, locationName: "Sea of Tranquility", country: "Moon", continent: "Oceania" });
    expect(controls).toHaveLength(12);
    expect(falseCertifications([{ claim_id: "nc3", supported: true, quote: "invented" }], controls)).toEqual(["nc3"]);
    expect(falseCertifications([{ claim_id: "nc3", supported: false, quote: "" }], controls)).toEqual([]);
  });
});
