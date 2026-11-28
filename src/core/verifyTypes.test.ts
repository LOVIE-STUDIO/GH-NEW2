import { describe, expect, it } from "vitest";
import { VERIFY_PROTOCOL, type VerifyClaim, type VerifyResult } from "./verifyTypes";

describe("verifyTypes", () => {
  it("uses the exact claim and result field contract", () => {
    const claim: VerifyClaim = {
      ref: "claim:test",
      title: "Battle of Hastings",
      year: 1066,
      place: "Hastings, England",
      lat: 50.91,
      lon: 0.49,
      description: null,
    };
    const result: VerifyResult = {
      ref: claim.ref,
      verdict: "AMBIGUOUS",
      title_ok: null,
      year_ok: null,
      place_ok: null,
      reliability: 50,
      needs_recheck: true,
      n_sources: 0,
      independent_families: 0,
      sources: [],
      corrected: null,
      models: [],
      cost_usd: 0,
      calls: 0,
    };
    expect(Object.keys(claim)).toEqual(["ref", "title", "year", "place", "lat", "lon", "description"]);
    expect(Object.keys(result)).toEqual([
      "ref",
      "verdict",
      "title_ok",
      "year_ok",
      "place_ok",
      "reliability",
      "needs_recheck",
      "n_sources",
      "independent_families",
      "sources",
      "corrected",
      "models",
      "cost_usd",
      "calls",
    ]);
  });

  it("keeps the protocol identifier stable for ledger writes", () => {
    expect(VERIFY_PROTOCOL).toBe("verify-v1-auto");
  });
});
