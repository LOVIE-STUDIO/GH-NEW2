import { describe, expect, it } from "vitest";
import { mechanicalDescriptionCorrection, validateGroundedDescription } from "./correctionDescription";

const BEFORE = {
  title: "The Wellington Ghost Scare",
  description: "In 1909 residents gathered in Wellington, New Zealand.",
  event_year: 1909,
};

describe("tier-1 mechanical description correction", () => {
  it("swaps standalone year tokens and an exact unambiguous old display-name token", () => {
    expect(mechanicalDescriptionCorrection(
      BEFORE,
      1908,
      { display_name: "Wellington, New Zealand", country: "New Zealand" },
      { display_name: "Auckland, New Zealand", country: "New Zealand" },
    )).toBe("In 1908 residents gathered in Auckland, New Zealand.");
  });

  it("does not perform a place swap when the old display-name token is ambiguous", () => {
    expect(mechanicalDescriptionCorrection(
      { ...BEFORE, description: "In 1909 Wellington met Wellington again." },
      1908,
      { display_name: "Wellington", country: "New Zealand" },
      { display_name: "Auckland", country: "New Zealand" },
    )).toBeNull();
  });

  it("does not treat embedded digits as year tokens", () => {
    expect(mechanicalDescriptionCorrection(
      { ...BEFORE, description: "Digits 19091 and 21909 are identifiers." },
      1908,
    )).toBeNull();
  });
});

describe("tier-2 grounded description validator", () => {
  const base = {
    originalDescription: "In 1216, royal forces besieged Farnham Castle near London.",
    title: "The Siege of Farnham Castle",
    year: 1217,
    place: { display_name: "Farnham, Surrey, England", country: "England" },
    oldYear: 1216,
    oldPlace: { display_name: "London, England", country: "England" },
    quotes: [
      "The siege occurred in 1217 at Farnham Castle in Surrey.",
      "Henry III ordered royal forces to retake Farnham Castle.",
    ],
  };

  it("accepts text whose numbers and proper nouns are traceable to quotes or corrected facts", () => {
    expect(validateGroundedDescription({
      ...base,
      text: "In 1217, Henry III ordered royal forces to retake Farnham Castle in Surrey.",
    })).toEqual({ ok: true });
  });

  it("rejects a new unsourced proper noun", () => {
    const result = validateGroundedDescription({
      ...base,
      text: "In 1217, Richard Marshal ordered royal forces to retake Farnham Castle in Surrey.",
    });
    expect(result).toEqual({ ok: false, reason: "unsourced_proper_noun" });
  });

  it("rejects a new unsourced number", () => {
    const result = validateGroundedDescription({
      ...base,
      text: "In 1217, 500 royal forces retook Farnham Castle in Surrey.",
    });
    expect(result).toEqual({ ok: false, reason: "unsourced_number" });
  });

  it("rejects a leftover old year", () => {
    const result = validateGroundedDescription({
      ...base,
      text: "In 1216, Henry III ordered royal forces to retake Farnham Castle in Surrey.",
    });
    expect(result).toEqual({ ok: false, reason: "stale_old_year" });
  });

  it("rejects a leftover old place", () => {
    const result = validateGroundedDescription({
      ...base,
      text: "In 1217, Henry III ordered royal forces to retake Farnham Castle near London.",
    });
    expect(result).toEqual({ ok: false, reason: "stale_old_place" });
  });
});
