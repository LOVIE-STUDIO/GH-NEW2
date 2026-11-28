import { describe, expect, it } from "vitest";
import type { ProvenQuote } from "./quoteProof";
import { decideConsensus, shouldRunTieBreak, type VerifyModelAssessment } from "./verifyConsensus";

function pq(over: Partial<ProvenQuote>): ProvenQuote {
  return {
    source_id: "S1",
    url: "https://one.example/item",
    domain: "one.example",
    family: "one.example",
    quote: "The event happened in 1066 at Hastings in England",
    proof: { found: true, year: true, place: true },
    discarded: false,
    note: null,
    context: "The event happened in 1066 at Hastings in England",
    ...over,
  };
}

function assessment(role: "A" | "B" | "C", verdict: string, over: Partial<VerifyModelAssessment> = {}): VerifyModelAssessment {
  return {
    role,
    verdict,
    title_ok: verdict === "TRUE" ? true : null,
    year_ok: verdict === "TRUE" ? true : null,
    place_ok: verdict === "TRUE" ? true : null,
    corrected: null,
    ...over,
  };
}

const trueEvidence = [
  pq({ source_id: "S1", family: "one.example", domain: "one.example" }),
  pq({ source_id: "S2", family: "two.example", domain: "two.example", url: "https://two.example/item" }),
];

describe("verifyConsensus branch table", () => {
  const cases: Array<{
    name: string;
    input: Parameters<typeof decideConsensus>[0];
    verdict: string;
    reason: string;
    needs_recheck?: boolean;
    reliability?: number;
  }> = [
    {
      name: "TRUE requires A true, B field approvals, two families, year proof, and place proof",
      input: { a: assessment("A", "TRUE"), b: assessment("B", "INSUFFICIENT", { title_ok: true, year_ok: true, place_ok: true }), proven: trueEvidence },
      verdict: "TRUE",
      reason: "a_true_b_fields_true_with_year_place_proof",
      reliability: 95,
    },
    {
      name: "year proof without place proof never becomes TRUE",
      input: {
        a: assessment("A", "TRUE"),
        b: assessment("B", "TRUE"),
        proven: trueEvidence.map((row) => ({ ...row, proof: { ...row.proof, place: false } })),
      },
      verdict: "AMBIGUOUS",
      reason: "year_proven_place_unproven",
      needs_recheck: true,
    },
    {
      name: "a single proven source family caps the outcome as single_family",
      input: {
        a: assessment("A", "TRUE"),
        b: assessment("B", "TRUE"),
        proven: [trueEvidence[0], { ...trueEvidence[0], source_id: "S2", url: "https://one.example/other" }],
      },
      verdict: "AMBIGUOUS",
      reason: "single_family",
      needs_recheck: true,
    },
    {
      name: "no proven source is UNVERIFIABLE",
      input: { a: assessment("A", "TRUE"), b: assessment("B", "TRUE"), proven: [] },
      verdict: "UNVERIFIABLE",
      reason: "no_proven_source",
    },
    {
      name: "nothing checkable is GENERIC",
      input: { a: assessment("A", "GENERIC"), b: assessment("B", "INSUFFICIENT"), proven: trueEvidence },
      verdict: "GENERIC",
      reason: "generic_scene",
    },
    {
      name: "A and B wrong agreement with a proven corrected value is accepted",
      input: {
        a: assessment("A", "WRONG_YEAR", { corrected: { year: 1091 } }),
        b: assessment("B", "WRONG_YEAR", { corrected: { year: 1091 } }),
        proven: [
          pq({ family: "one.example", quote: "The correct year was 1091 at Hastings" }),
          pq({ source_id: "S2", family: "two.example", quote: "Records place the event in 1091 in England" }),
        ],
      },
      verdict: "WRONG_YEAR",
      reason: "ab_wrong_agreement",
      reliability: 0,
    },
    {
      name: "A and B disagreement without C is AMBIGUOUS with recheck",
      input: { a: assessment("A", "TRUE"), b: assessment("B", "WRONG_YEAR"), proven: trueEvidence },
      verdict: "AMBIGUOUS",
      reason: "no_consensus",
      needs_recheck: true,
    },
    {
      name: "a two-of-three wrong majority is accepted under the same evidence rule",
      input: {
        a: assessment("A", "FALSE", { corrected: { title: "Correct Name" } }),
        b: assessment("B", "AMBIGUOUS"),
        c: assessment("C", "FALSE", { corrected: { title: "Correct Name" } }),
        proven: [
          pq({ family: "one.example", quote: "The correct name appears in the account" }),
          pq({ source_id: "S2", family: "two.example", quote: "Correct Name is the attested event" }),
        ],
      },
      verdict: "FALSE",
      reason: "two_of_three_wrong_majority",
      reliability: 0,
    },
    {
      name: "NOT_REAL without positive proof becomes UNVERIFIABLE",
      input: { a: assessment("A", "NOT_REAL"), b: assessment("B", "NOT_REAL"), proven: trueEvidence },
      verdict: "UNVERIFIABLE",
      reason: "not_real_without_positive_evidence",
    },
    {
      name: "NOT_REAL with positive proof is accepted",
      input: {
        a: assessment("A", "NOT_REAL"),
        b: assessment("B", "NOT_REAL"),
        proven: [
          pq({ family: "one.example", quote: "Modern scholars call the story a hoax" }),
          pq({ source_id: "S2", family: "two.example", quote: "The event never happened in records" }),
        ],
      },
      verdict: "NOT_REAL",
      reason: "ab_wrong_agreement",
      reliability: 0,
    },
  ];

  it.each(cases)("$name", (row) => {
    const out = decideConsensus(row.input);
    expect(out.verdict).toBe(row.verdict);
    expect(out.reason).toBe(row.reason);
    if (row.needs_recheck !== undefined) expect(out.needs_recheck).toBe(row.needs_recheck);
    if (row.reliability !== undefined) expect(out.reliability).toBe(row.reliability);
  });

  it("uses computeReliability source counts and family counts for TRUE", () => {
    const out = decideConsensus({ a: assessment("A", "TRUE"), b: assessment("B", "TRUE"), proven: trueEvidence });
    expect(out.reliability).toBe(95);
    expect(out.n_sources).toBe(2);
    expect(out.independent_families).toBe(2);
  });

  it("runs C only for disagreement or a wrong verdict with fewer than two proven sources", () => {
    expect(shouldRunTieBreak(assessment("A", "TRUE"), assessment("B", "TRUE"), trueEvidence)).toBe(false);
    expect(shouldRunTieBreak(assessment("A", "TRUE"), assessment("B", "AMBIGUOUS"), trueEvidence)).toBe(true);
    expect(shouldRunTieBreak(assessment("A", "WRONG_YEAR"), assessment("B", "WRONG_YEAR"), [trueEvidence[0]])).toBe(true);
    expect(shouldRunTieBreak(assessment("A", "WRONG_YEAR"), assessment("B", "WRONG_YEAR"), trueEvidence)).toBe(false);
  });

  it("negative control: single-family proof must not produce TRUE", () => {
    const out = decideConsensus({
      a: assessment("A", "TRUE"),
      b: assessment("B", "TRUE"),
      proven: [trueEvidence[0], { ...trueEvidence[0], source_id: "S9" }],
    });
    expect(out.verdict).not.toBe("TRUE");
    expect(out.reason).toBe("single_family");
  });
});
