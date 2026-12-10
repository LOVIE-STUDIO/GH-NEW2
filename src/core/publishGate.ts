// EDQ-BUILD-NEWEVENTPIPE-1210-973 — pure publication gate.
import { computeReliability, RELIABILITY_PLAY_MIN, type FactCheckVerdict } from "./eventReliability";
import type { CandidateHint } from "./narrationGrounding";

export type BlindVerificationSummary = {
  verdict: FactCheckVerdict;
  title_ok: boolean | null;
  year_ok: boolean | null;
  place_ok: boolean | null;
  n_sources: number;
  independent_families: number;
  sources: unknown[];
  corrected?: unknown | null;
};

export type PublishGateInput = {
  status: string;
  factsLocked: boolean;
  panelPassed: boolean;
  negativeControlsClean: boolean;
  imageVariantCount: number;
  chronoClean: boolean;
  imageHeld: boolean;
  hints: readonly CandidateHint[];
  verification: BlindVerificationSummary | null;
};

export type PublishGateResult = {
  wouldPublish: boolean;
  reasons: string[];
  reliability: number | null;
  needsRecheck: boolean | null;
};

export function evaluatePublishGate(input: PublishGateInput): PublishGateResult {
  const reasons: string[] = [];
  if (input.status !== "checked") reasons.push(`candidate_status_${input.status}_not_checked`);
  if (!input.factsLocked) reasons.push("facts_not_locked");
  if (!input.panelPassed) reasons.push("panel_not_passed");
  if (!input.negativeControlsClean) reasons.push("negative_controls_not_clean");
  if (input.imageVariantCount < 2) reasons.push(`image_variants_${input.imageVariantCount}_below_2`);
  if (input.imageHeld) reasons.push("image_held");
  if (!input.chronoClean) reasons.push("chrono_not_clean");
  const hintPairs = new Set(input.hints.map((h) => `${h.type}:${h.tier}`));
  if (input.hints.length !== 10 || hintPairs.size !== 10) reasons.push(`hints_${input.hints.length}_not_exactly_10`);
  let reliability: number | null = null;
  let needsRecheck: boolean | null = null;
  if (!input.verification) {
    reasons.push("blind_verification_missing");
  } else {
    const scored = computeReliability({
      verdict: input.verification.verdict,
      title_ok: input.verification.title_ok,
      year_ok: input.verification.year_ok,
      place_ok: input.verification.place_ok,
      n_sources: input.verification.n_sources,
      independentDomains: input.verification.independent_families,
    });
    reliability = scored.reliability;
    needsRecheck = scored.needs_recheck;
    if (scored.verdict !== "TRUE") reasons.push(`blind_verdict_${scored.verdict}_not_TRUE`);
    if (input.verification.independent_families < 2) reasons.push(`blind_families_${input.verification.independent_families}_below_2`);
    if (reliability < RELIABILITY_PLAY_MIN) reasons.push(`reliability_${reliability}_below_${RELIABILITY_PLAY_MIN}`);
  }
  return { wouldPublish: reasons.length === 0, reasons, reliability, needsRecheck };
}

export function eventSlugFor(title: string, year: number): string {
  const base = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 72) || "event";
  return `${base}-${year < 0 ? `${Math.abs(year)}bce` : year}`;
}
