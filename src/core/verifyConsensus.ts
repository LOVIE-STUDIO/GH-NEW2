import { computeReliability, type FactCheckVerdict } from "./eventReliability";
import { containsYear } from "./factLock";
import { normalizeProofText, placeTokens, type ProvenQuote } from "./quoteProof";

export type VerifyModelAssessment = {
  role: "A" | "B" | "C";
  verdict: string;
  title_ok: boolean | null;
  year_ok: boolean | null;
  place_ok: boolean | null;
  corrected: { year?: number; title?: string; place?: string } | null;
};

export type VerifyConsensusInput = {
  a: VerifyModelAssessment | null;
  b: VerifyModelAssessment | null;
  c?: VerifyModelAssessment | null;
  proven: readonly ProvenQuote[];
  genericScene?: boolean;
};

export type VerifyConsensusResult = {
  verdict: FactCheckVerdict;
  title_ok: boolean | null;
  year_ok: boolean | null;
  place_ok: boolean | null;
  reliability: number;
  needs_recheck: boolean;
  n_sources: number;
  independent_families: number;
  corrected: { year?: number; title?: string; place?: string } | null;
  reason: string;
};

const WRONG_CLASSES = new Set<FactCheckVerdict>(["FALSE", "WRONG_YEAR", "WRONG_PLACE", "MISNAMED", "NOT_REAL"]);

function provenOnly(rows: readonly ProvenQuote[]): ProvenQuote[] {
  return rows.filter((row) => !row.discarded && row.proof.found);
}

function familiesOf(rows: readonly ProvenQuote[]): string[] {
  return [...new Set(rows.map((row) => row.family).filter((family) => family.length > 0))].sort();
}

function finalize(input: {
  verdict: FactCheckVerdict;
  title_ok: boolean | null;
  year_ok: boolean | null;
  place_ok: boolean | null;
  corrected: { year?: number; title?: string; place?: string } | null;
  reason: string;
  needsRecheck?: boolean;
  proven: readonly ProvenQuote[];
}): VerifyConsensusResult {
  const proven = provenOnly(input.proven);
  const families = familiesOf(proven);
  const scored = computeReliability({
    verdict: input.verdict,
    title_ok: input.title_ok,
    year_ok: input.year_ok,
    place_ok: input.place_ok,
    n_sources: proven.length,
    independentDomains: families.length,
  });
  return {
    verdict: scored.verdict,
    title_ok: input.title_ok,
    year_ok: input.year_ok,
    place_ok: input.place_ok,
    reliability: scored.reliability,
    needs_recheck: scored.needs_recheck || input.needsRecheck === true,
    n_sources: proven.length,
    independent_families: families.length,
    corrected: input.corrected,
    reason: input.reason,
  };
}

function hasTwoFamilyEvidence(proven: readonly ProvenQuote[]): boolean {
  const rows = provenOnly(proven);
  return rows.length >= 2 && familiesOf(rows).length >= 2;
}

function hasTrueEvidence(proven: readonly ProvenQuote[]): boolean {
  const rows = provenOnly(proven);
  return (
    hasTwoFamilyEvidence(rows) &&
    rows.some((row) => row.proof.year) &&
    rows.some((row) => row.proof.place)
  );
}

function normalizedIncludes(text: string, phrase: string): boolean {
  const normalizedText = normalizeProofText(text);
  const normalizedPhrase = normalizeProofText(phrase);
  return normalizedPhrase.length >= 4 && normalizedText.includes(normalizedPhrase);
}

function quoteHasCorrectedValue(row: ProvenQuote, corrected: { year?: number; title?: string; place?: string } | null): boolean {
  if (!corrected) return false;
  if (typeof corrected.year === "number" && containsYear(row.quote, corrected.year, "en")) return true;
  if (typeof corrected.title === "string" && normalizedIncludes(row.quote, corrected.title)) return true;
  if (typeof corrected.place === "string") {
    const normalizedQuote = normalizeProofText(row.quote);
    if (placeTokens(corrected.place).some((token) => normalizedQuote.includes(token))) return true;
  }
  return false;
}

function anyQuoteHasCorrectedValue(
  proven: readonly ProvenQuote[],
  corrected: { year?: number; title?: string; place?: string } | null,
): boolean {
  return provenOnly(proven).some((row) => quoteHasCorrectedValue(row, corrected));
}

function quoteStatesNotReal(quote: string): boolean {
  const normalized = normalizeProofText(quote);
  return (
    normalized.includes("did not happen") ||
    normalized.includes("never happened") ||
    normalized.includes("did not occur") ||
    normalized.includes("never occurred") ||
    normalized.includes("hoax") ||
    normalized.includes("misattributed")
  );
}

function wrongEvidenceOk(
  verdict: FactCheckVerdict,
  proven: readonly ProvenQuote[],
  corrected: { year?: number; title?: string; place?: string } | null,
): boolean {
  if (!hasTwoFamilyEvidence(proven)) return false;
  if (verdict === "NOT_REAL") {
    return provenOnly(proven).some((row) => quoteStatesNotReal(row.quote));
  }
  return anyQuoteHasCorrectedValue(proven, corrected);
}

function isWrongClass(value: string): value is FactCheckVerdict {
  return WRONG_CLASSES.has(value as FactCheckVerdict);
}

function correctedOf(rows: Array<VerifyModelAssessment | null | undefined>): { year?: number; title?: string; place?: string } | null {
  for (const row of rows) {
    if (row?.corrected && Object.keys(row.corrected).length > 0) return row.corrected;
  }
  return null;
}

function flagsForWrong(verdict: FactCheckVerdict): { title_ok: boolean | null; year_ok: boolean | null; place_ok: boolean | null } {
  return {
    title_ok: verdict === "MISNAMED" ? false : null,
    year_ok: verdict === "WRONG_YEAR" ? false : null,
    place_ok: verdict === "WRONG_PLACE" ? false : null,
  };
}

export function shouldRunTieBreak(
  a: VerifyModelAssessment | null,
  b: VerifyModelAssessment | null,
  proven: readonly ProvenQuote[],
): boolean {
  if (!a || !b) return false;
  if (a.verdict !== b.verdict) return true;
  return isWrongClass(a.verdict) && provenOnly(proven).length < 2;
}

export function decideConsensus(input: VerifyConsensusInput): VerifyConsensusResult {
  const proven = provenOnly(input.proven);
  const families = familiesOf(proven);
  const a = input.a;
  const b = input.b;
  const c = input.c ?? null;

  if (input.genericScene === true || (a?.verdict === "GENERIC" && (b?.verdict === "GENERIC" || b?.verdict === "INSUFFICIENT"))) {
    return finalize({
      verdict: "GENERIC",
      title_ok: null,
      year_ok: null,
      place_ok: null,
      corrected: null,
      reason: "generic_scene",
      proven,
    });
  }

  if (proven.length === 0) {
    return finalize({
      verdict: "UNVERIFIABLE",
      title_ok: null,
      year_ok: null,
      place_ok: null,
      corrected: null,
      reason: "no_proven_source",
      proven,
    });
  }

  if (families.length < 2) {
    return finalize({
      verdict: "AMBIGUOUS",
      title_ok: null,
      year_ok: proven.some((row) => row.proof.year) ? true : null,
      place_ok: proven.some((row) => row.proof.place) ? true : null,
      corrected: null,
      reason: "single_family",
      needsRecheck: true,
      proven,
    });
  }

  const yearProven = proven.some((row) => row.proof.year);
  const placeProven = proven.some((row) => row.proof.place);

  if (
    a?.verdict === "TRUE" &&
    b?.title_ok === true &&
    b.year_ok === true &&
    b.place_ok === true &&
    hasTrueEvidence(proven)
  ) {
    return finalize({
      verdict: "TRUE",
      title_ok: true,
      year_ok: true,
      place_ok: true,
      corrected: null,
      reason: "a_true_b_fields_true_with_year_place_proof",
      proven,
    });
  }

  if (a && b && a.verdict === b.verdict && isWrongClass(a.verdict)) {
    const verdict = a.verdict as FactCheckVerdict;
    const corrected = correctedOf([a, b]);
    if (wrongEvidenceOk(verdict, proven, corrected)) {
      return finalize({
        verdict,
        ...flagsForWrong(verdict),
        corrected,
        reason: "ab_wrong_agreement",
        proven,
      });
    }
    if (verdict === "NOT_REAL") {
      return finalize({
        verdict: "UNVERIFIABLE",
        title_ok: null,
        year_ok: null,
        place_ok: null,
        corrected: null,
        reason: "not_real_without_positive_evidence",
        proven,
      });
    }
  }

  if (c) {
    const rows = [a, b, c].filter((row): row is VerifyModelAssessment => row !== null);
    const counts = new Map<string, VerifyModelAssessment[]>();
    for (const row of rows) {
      const bucket = counts.get(row.verdict) ?? [];
      bucket.push(row);
      counts.set(row.verdict, bucket);
    }
    for (const [verdictText, supporters] of [...counts.entries()].sort((x, y) => y[1].length - x[1].length)) {
      if (supporters.length < 2 || !isWrongClass(verdictText)) continue;
      const verdict = verdictText as FactCheckVerdict;
      const corrected = correctedOf(supporters);
      if (!wrongEvidenceOk(verdict, proven, corrected)) continue;
      return finalize({
        verdict,
        ...flagsForWrong(verdict),
        corrected,
        reason: "two_of_three_wrong_majority",
        proven,
      });
    }
  }

  if (yearProven && !placeProven) {
    return finalize({
      verdict: "AMBIGUOUS",
      title_ok: null,
      year_ok: true,
      place_ok: null,
      corrected: null,
      reason: "year_proven_place_unproven",
      needsRecheck: true,
      proven,
    });
  }

  return finalize({
    verdict: "AMBIGUOUS",
    title_ok: null,
    year_ok: yearProven ? true : null,
    place_ok: placeProven ? true : null,
    corrected: null,
    reason: "no_consensus",
    needsRecheck: true,
    proven,
  });
}
