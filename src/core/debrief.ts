import {
  applyHintPenalty,
  calculateLocationAccuracy,
  calculateYearAccuracy,
  getEraScale,
  haversineDistanceKm,
} from "./rules";
import { TIER_PENALTY_RATE } from "./hintPenalties";
import type {
  AnalyzeGuessInput,
  DebriefCompassDirection,
  DebriefCoverage,
  DebriefGuessAnalysis,
  DebriefHintReview,
  DebriefOthersRow,
  DebriefOthersSummary,
  ReviewHintsInput,
} from "./learnTypes";

const COMPASS: readonly DebriefCompassDirection[] = [
  "north",
  "north-east",
  "east",
  "south-east",
  "south",
  "south-west",
  "west",
  "north-west",
];

export function centuryBucket(year: number): number {
  return Math.floor(year / 100);
}

export function decadeBucket(year: number): number {
  return Math.floor(year / 10);
}

function normalizeContinent(value: string | null | undefined): string | null {
  const normalized = value?.trim().toLowerCase() ?? "";
  return normalized === "" || normalized === "unknown" ? null : normalized;
}

function compassDirection(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  distanceKm: number
): DebriefCompassDirection | null {
  if (distanceKm < 0.5) return null;
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const degrees = (Math.atan2(y, x) * 180) / Math.PI;
  const normalized = (degrees + 360) % 360;
  return COMPASS[Math.round(normalized / 45) % 8];
}

function continentMatch(
  guessContinent: string | null,
  eventContinent: string | null
): true | false | "unknown" {
  const guess = normalizeContinent(guessContinent);
  const truth = normalizeContinent(eventContinent);
  if (guess === null || truth === null) return "unknown";
  return guess === truth;
}

export function analyzeGuess(input: AnalyzeGuessInput): DebriefGuessAnalysis | null {
  if (
    input.guessYear === null ||
    input.guessLat === null ||
    input.guessLng === null ||
    input.eventLat === null ||
    input.eventLng === null
  ) {
    return null;
  }

  const guess = { lat: input.guessLat, lng: input.guessLng };
  const truth = { lat: input.eventLat, lng: input.eventLng };
  const yearErrorSigned = input.guessYear - input.eventYear;
  const distanceKm = haversineDistanceKm(guess, truth);
  const yearAccuracy = calculateYearAccuracy(
    yearErrorSigned,
    input.eventYear,
    input.referenceYear
  );
  const locationAccuracy = calculateLocationAccuracy(distanceKm);
  const penalized = applyHintPenalty(
    yearAccuracy,
    locationAccuracy,
    input.eventYear,
    input.referenceYear,
    input.penaltyWhenRate ?? 0,
    input.penaltyWhereRate ?? 0
  );

  return {
    yearErrorSigned,
    direction: yearErrorSigned === 0 ? "exact" : yearErrorSigned > 0 ? "later" : "earlier",
    distanceKm,
    compass: compassDirection(guess, truth, distanceKm),
    sameCentury: centuryBucket(input.guessYear) === centuryBucket(input.eventYear),
    sameDecade: decadeBucket(input.guessYear) === decadeBucket(input.eventYear),
    sameContinent: continentMatch(input.guessContinent, input.eventContinent),
    yearAccuracy,
    locationAccuracy,
    finalYearAccuracy: penalized.yearAccuracy,
    finalLocationAccuracy: penalized.locationAccuracy,
  };
}

function coverageFor(
  hint: { tier: number; type: "when" | "where" },
  input: ReviewHintsInput
): DebriefCoverage {
  if (hint.type === "when" && (hint.tier === 1 || hint.tier === 3)) {
    if (input.guessYear === null) return "unknown";
    const same = hint.tier === 1
      ? centuryBucket(input.guessYear) === centuryBucket(input.eventYear)
      : decadeBucket(input.guessYear) === decadeBucket(input.eventYear);
    return same ? "already_covered" : "missed";
  }
  if (hint.type === "where" && hint.tier === 1) {
    const match = continentMatch(input.guessContinent, input.eventContinent);
    return match === "unknown" ? "unknown" : match ? "already_covered" : "missed";
  }
  return "n/a";
}

function breakEvenAccuracy(
  hint: { tier: number; type: "when" | "where"; used: boolean },
  coverage: DebriefCoverage,
  input: ReviewHintsInput
): number | null {
  if (hint.used || coverage === "n/a") return null;
  const penaltyRate = TIER_PENALTY_RATE[hint.tier];
  if (penaltyRate == null) return null;

  if (hint.type === "when" && (hint.tier === 1 || hint.tier === 3)) {
    if (input.guessYear === null) return null;
    const rawAccuracy = calculateYearAccuracy(
      input.guessYear - input.eventYear,
      input.eventYear,
      input.referenceYear
    );
    const effectiveRate = Math.min(
      Math.max(penaltyRate / getEraScale(input.eventYear, input.referenceYear), 0),
      100
    ) / 100;
    if (effectiveRate >= 1) return 100;
    return Math.min(100, Math.round(rawAccuracy / (1 - effectiveRate)));
  }

  if (hint.type === "where" && hint.tier === 1) {
    if (
      input.guessLat === null ||
      input.guessLng === null ||
      input.eventLat === null ||
      input.eventLng === null
    ) {
      return null;
    }
    const rawAccuracy = calculateLocationAccuracy(
      haversineDistanceKm(
        { lat: input.guessLat, lng: input.guessLng },
        { lat: input.eventLat, lng: input.eventLng }
      )
    );
    const effectiveRate = Math.min(Math.max(penaltyRate, 0), 100) / 100;
    if (effectiveRate >= 1) return 100;
    return Math.min(100, Math.round(rawAccuracy / (1 - effectiveRate)));
  }

  return null;
}

export function reviewHints(input: ReviewHintsInput): DebriefHintReview[] {
  return input.hints.map((hint) => {
    const coverage = coverageFor(hint, input);
    return {
      ...hint,
      penaltyRate: TIER_PENALTY_RATE[hint.tier] ?? 0,
      coverage,
      breakEvenAccuracy: breakEvenAccuracy(hint, coverage, input),
    };
  });
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function summarizeOthers(
  rows: readonly DebriefOthersRow[]
): DebriefOthersSummary | null {
  const valid = rows.filter(
    (row) => Number.isFinite(row.yearError) && Number.isFinite(row.distanceKm)
  );
  if (valid.length < 10) return null;
  return {
    sampleSize: valid.length,
    medianYearError: median(valid.map((row) => row.yearError)),
    medianDistanceKm: median(valid.map((row) => row.distanceKm)),
  };
}
