import { describe, expect, it } from "vitest";
import {
  applyHintPenalty,
  calculateLocationAccuracy,
  calculateYearAccuracy,
  getEraScale,
} from "./rules";
import { TIER_PENALTY_RATE } from "./hintPenalties";
import {
  analyzeGuess,
  centuryBucket,
  decadeBucket,
  reviewHints,
  summarizeOthers,
} from "./debrief";

const baseGuess = {
  eventYear: 1900,
  eventLat: 10,
  eventLng: 20,
  eventContinent: "Europe",
  guessYear: 1900,
  guessLat: 10,
  guessLng: 20,
  guessContinent: "Europe",
  referenceYear: 2025,
  penaltyWhenRate: 0,
  penaltyWhereRate: 0,
};

describe("centuryBucket and decadeBucket signed-year boundaries", () => {
  it("uses floor buckets for negative years instead of truncating toward zero", () => {
    expect(centuryBucket(-100)).toBe(centuryBucket(-1));
    expect(centuryBucket(-101)).not.toBe(centuryBucket(-100));
    expect(decadeBucket(-10)).toBe(decadeBucket(-1));
    expect(decadeBucket(-11)).not.toBe(decadeBucket(-10));
  });

  it("keeps the year-zero boundary distinct from negative years", () => {
    expect(centuryBucket(0)).toBe(centuryBucket(99));
    expect(centuryBucket(0)).not.toBe(centuryBucket(-1));
    expect(decadeBucket(0)).toBe(decadeBucket(9));
    expect(decadeBucket(0)).not.toBe(decadeBucket(-1));
  });
});

describe("analyzeGuess", () => {
  it("returns exact direction, zero distance, no compass and matching buckets for an exact guess", () => {
    const out = analyzeGuess(baseGuess);
    expect(out).not.toBeNull();
    expect(out).toMatchObject({
      yearErrorSigned: 0,
      direction: "exact",
      distanceKm: 0,
      compass: null,
      sameCentury: true,
      sameDecade: true,
      sameContinent: true,
      yearAccuracy: 100,
      locationAccuracy: 100,
    });
  });

  it("returns a signed later year error and an 8-point compass direction", () => {
    const out = analyzeGuess({
      ...baseGuess,
      guessYear: 1912,
      guessLat: 0,
      guessLng: 20,
    });
    expect(out?.yearErrorSigned).toBe(12);
    expect(out?.direction).toBe("later");
    expect(out?.compass).toBe("north");
    expect(out?.distanceKm).toBeGreaterThan(1100);
    expect(out?.distanceKm).toBeLessThan(1120);
  });

  it("returns earlier for a negative signed year error", () => {
    const out = analyzeGuess({ ...baseGuess, guessYear: 1887 });
    expect(out?.yearErrorSigned).toBe(-13);
    expect(out?.direction).toBe("earlier");
  });

  it("compares negative-year centuries and decades with floor semantics", () => {
    const out = analyzeGuess({
      ...baseGuess,
      eventYear: -1,
      guessYear: -100,
    });
    expect(out?.sameCentury).toBe(true);
    expect(out?.sameDecade).toBe(false);
  });

  it("returns unknown continent rather than treating it as a miss", () => {
    const out = analyzeGuess({ ...baseGuess, guessContinent: null });
    expect(out?.sameContinent).toBe("unknown");
  });

  it("returns null when the round has no complete guess", () => {
    expect(analyzeGuess({ ...baseGuess, guessYear: null })).toBeNull();
    expect(analyzeGuess({ ...baseGuess, guessLat: null })).toBeNull();
    expect(analyzeGuess({ ...baseGuess, guessLng: null })).toBeNull();
  });
});

describe("reviewHints", () => {
  const hints = [
    { id: "w1", tier: 1, type: "where" as const, content: "continent", used: false },
    { id: "w2", tier: 2, type: "where" as const, content: "landmark", used: false },
    { id: "w3", tier: 3, type: "where" as const, content: "region", used: false },
    { id: "t1", tier: 1, type: "when" as const, content: "century", used: false },
    { id: "t3", tier: 3, type: "when" as const, content: "decade", used: true },
  ];

  it("marks already-covered, missed, unknown and n/a coverage without parsing hint text", () => {
    const out = reviewHints({
      eventYear: 1900,
      eventLat: 10,
      eventLng: 20,
      eventContinent: "Europe",
      guessYear: 1905,
      guessLat: 10,
      guessLng: 20,
      guessContinent: "Asia",
      referenceYear: 2025,
      hints,
    });
    expect(out.find((h) => h.id === "w1")?.coverage).toBe("missed");
    expect(out.find((h) => h.id === "w2")?.coverage).toBe("n/a");
    expect(out.find((h) => h.id === "w3")?.coverage).toBe("n/a");
    expect(out.find((h) => h.id === "t1")?.coverage).toBe("already_covered");
    expect(out.find((h) => h.id === "t3")?.coverage).toBe("already_covered");
  });

  it("returns unknown coverage when a checkable input is absent", () => {
    const out = reviewHints({
      eventYear: 1900,
      eventLat: 10,
      eventLng: 20,
      eventContinent: null,
      guessYear: null,
      guessLat: null,
      guessLng: null,
      guessContinent: null,
      referenceYear: 2025,
      hints,
    });
    expect(out.find((h) => h.id === "w1")?.coverage).toBe("unknown");
    expect(out.find((h) => h.id === "t1")?.coverage).toBe("unknown");
  });

  it("computes WHEN break-even from the era-discounted penalty rate owned by rules.ts", () => {
    const eventYear = 1900;
    const referenceYear = 2025;
    const guessYear = 1950;
    const rawAccuracy = calculateYearAccuracy(guessYear - eventYear, eventYear, referenceYear);
    const rate = TIER_PENALTY_RATE[1];
    const effectiveRate = rate / getEraScale(eventYear, referenceYear) / 100;
    const expected = Math.min(100, Math.round(rawAccuracy / (1 - effectiveRate)));

    const out = reviewHints({
      eventYear,
      eventLat: 10,
      eventLng: 20,
      eventContinent: "Europe",
      guessYear,
      guessLat: 10,
      guessLng: 20,
      guessContinent: "Europe",
      referenceYear,
      hints,
    });

    expect(out.find((h) => h.id === "t1")?.breakEvenAccuracy).toBe(expected);
    const penalized = applyHintPenalty(rawAccuracy, 100, eventYear, referenceYear, rate, 0);
    expect(penalized.yearAccuracy).toBe(Math.floor(rawAccuracy * (1 - effectiveRate)));
  });

  it("computes WHERE break-even without era discount and omits it for used or informational hints", () => {
    const distanceGuessLat = 15;
    const distanceKm = 555.975;
    const rawAccuracy = calculateLocationAccuracy(distanceKm);
    const rate = TIER_PENALTY_RATE[1];
    const expected = Math.min(100, Math.round(rawAccuracy / (1 - rate / 100)));

    const out = reviewHints({
      eventYear: 1900,
      eventLat: 10,
      eventLng: 20,
      eventContinent: "Europe",
      guessYear: 1900,
      guessLat: distanceGuessLat,
      guessLng: 20,
      guessContinent: "Europe",
      referenceYear: 2025,
      hints,
    });

    expect(out.find((h) => h.id === "w1")?.breakEvenAccuracy).toBe(expected);
    expect(out.find((h) => h.id === "t3")?.breakEvenAccuracy).toBeNull();
    expect(out.find((h) => h.id === "w2")?.breakEvenAccuracy).toBeNull();
  });
});

describe("summarizeOthers", () => {
  it("returns null for n=9", () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ yearError: i, distanceKm: i * 10 }));
    expect(summarizeOthers(rows)).toBeNull();
  });

  it("returns medians for n=10 and never individual rows", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ yearError: i, distanceKm: i * 10 }));
    expect(summarizeOthers(rows)).toEqual({
      sampleSize: 10,
      medianYearError: 4.5,
      medianDistanceKm: 45,
    });
  });
});
