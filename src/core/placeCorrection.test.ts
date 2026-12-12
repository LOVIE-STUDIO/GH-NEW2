import { describe, expect, it } from "vitest";
import {
  continentForCountryName,
  iso2ForCountryName,
  parseStructuredCorrectionPlace,
  placeMatchesStored,
  structuredPlaceEquals,
  validateCorrectionPlace,
} from "./placeCorrection";

const LONDON = {
  display_name: "London, England",
  country: "United Kingdom",
  latitude: 51.5072,
  longitude: -0.1276,
};

describe("structured correction place parsing", () => {
  it("parses a valid structured place and normalizes whitespace", () => {
    expect(parseStructuredCorrectionPlace({
      display_name: "  London,   England  ",
      country: " United   Kingdom ",
      latitude: "51.5072",
      longitude: "-0.1276",
    })).toEqual({
      display_name: "London, England",
      country: "United Kingdom",
      latitude: 51.5072,
      longitude: -0.1276,
    });
  });

  it("rejects missing fields, nonnumeric coordinates, and out-of-range coordinates", () => {
    expect(parseStructuredCorrectionPlace("London")).toBeNull();
    expect(parseStructuredCorrectionPlace({ ...LONDON, country: "" })).toBeNull();
    expect(parseStructuredCorrectionPlace({ ...LONDON, latitude: 91 })).toBeNull();
    expect(parseStructuredCorrectionPlace({ ...LONDON, longitude: -181 })).toBeNull();
    expect(parseStructuredCorrectionPlace({ ...LONDON, latitude: "51 north" })).toBeNull();
  });
});

describe("structured place equality and stored comparison", () => {
  it("compares structured places after whitespace/case normalization", () => {
    expect(structuredPlaceEquals(LONDON, {
      display_name: " london,   england ",
      country: "united kingdom",
      latitude: 51.5072,
      longitude: -0.1276,
    })).toBe(true);
    expect(structuredPlaceEquals(LONDON, { ...LONDON, latitude: 51.5073 })).toBe(false);
  });

  it("recognizes an exact restatement of the stored place", () => {
    expect(placeMatchesStored(LONDON, {
      display_name: "London, England",
      country: "United Kingdom",
      latitude: 51.5072,
      longitude: -0.1276,
    })).toBe(true);
    expect(placeMatchesStored(LONDON, {
      display_name: "London, England",
      country: "United Kingdom",
      latitude: 53.4808,
      longitude: -2.2426,
    })).toBe(false);
  });
});

describe("country-code and continent derivation", () => {
  it("maps ISO names and production aliases deterministically", () => {
    expect(iso2ForCountryName("United Kingdom")).toBe("GB");
    expect(iso2ForCountryName("United States")).toBe("US");
    expect(iso2ForCountryName("England")).toBe("GB");
    expect(iso2ForCountryName("Scotland")).toBe("GB");
    expect(iso2ForCountryName("Antarctica")).toBe("AQ");
    expect(iso2ForCountryName("Iraq")).toBe("IQ");
    expect(iso2ForCountryName("Atlantis")).toBeNull();
  });

  it("derives continent through continentForCountryCode rather than legacy boxes", () => {
    expect(continentForCountryName("United Kingdom", 51.5072, -0.1276)).toBe("Europe");
    expect(continentForCountryName("United States", 38.9072, -77.0369)).toBe("North America");
    expect(continentForCountryName("Antarctica", -77.5, 166.0)).toBe("Antarctica");
    expect(continentForCountryName("Iraq", 32.5, 44.4)).toBe("Asia");
  });
});

describe("correction place sanity gate", () => {
  it("accepts a different valid place whose coordinates are inside the proposed country", () => {
    const result = validateCorrectionPlace(LONDON, {
      display_name: "Manchester, England",
      country: "United Kingdom",
      latitude: 53.4808,
      longitude: -2.2426,
    });
    expect(result).toEqual({ ok: true, place: LONDON });
  });

  it("rejects the stored point as a non-correction", () => {
    const result = validateCorrectionPlace(LONDON, {
      display_name: "London, England",
      country: "United Kingdom",
      latitude: 51.5072,
      longitude: -0.1276,
    });
    expect(result).toEqual({ ok: false, reason: "place_same_as_stored" });
  });

  it("rejects coordinates inconsistent with the proposed country", () => {
    const result = validateCorrectionPlace({
      display_name: "Paris, France",
      country: "Spain",
      latitude: 48.8566,
      longitude: 2.3522,
    }, null);
    expect(result).toEqual({ ok: false, reason: "place_country_inconsistent" });
  });
});
