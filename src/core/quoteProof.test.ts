import { describe, expect, it } from "vitest";
import { normalizeProofText, placeTokens, proveQuote, proveQuotes, type VerifyEvidenceSource } from "./quoteProof";
import { SAFE_FETCH_MAX_BYTES, assertBodySize, isForbiddenIp, validateUrlSafety } from "../../scripts/verify/lib/safeFetch";

const claim = { year: 1066, place: "Hastings, England" };

function source(text: string, over: Partial<VerifyEvidenceSource> = {}): VerifyEvidenceSource {
  return {
    id: "S1",
    url: "https://source.example/item",
    domain: "source.example",
    family: "source.example",
    text,
    ...over,
  };
}

describe("quoteProof normalization and mechanical proof", () => {
  it("proves a quote despite case, whitespace, and punctuation differences", () => {
    const row = proveQuote({
      claim,
      sources: [source("The battle was fought in 1066 near Hastings, England! Harold fell there.")],
      citation: { source_id: "S1", quote: "  the battle was fought in 1066 near Hastings  " },
    });
    expect(row.proof).toEqual({ found: true, year: true, place: true });
    expect(row.discarded).toBe(false);
  });

  it("proves ordered ellipsis segments when each segment has at least four words", () => {
    const row = proveQuote({
      claim,
      sources: [source("The battle was fought in 1066 after a hard crossing and ended near Hastings in England.")],
      citation: { source_id: "S1", quote: "The battle was fought in 1066 ... near Hastings in England" },
    });
    expect(row.proof.found).toBe(true);
    expect(row.proof.year).toBe(true);
    expect(row.proof.place).toBe(true);
  });

  it("rejects out-of-order ellipsis segments", () => {
    const row = proveQuote({
      claim,
      sources: [source("Near Hastings in England the account ends. The battle was fought in 1066.")],
      citation: { source_id: "S1", quote: "The battle was fought ... near Hastings in England" },
    });
    expect(row.proof.found).toBe(false);
    expect(row.discarded).toBe(true);
  });

  it("rejects an ellipsis segment shorter than four words", () => {
    const row = proveQuote({
      claim,
      sources: [source("The battle was fought in 1066 and ended near Hastings in England.")],
      citation: { source_id: "S1", quote: "The battle was ... near Hastings in England" },
    });
    expect(row.proof.found).toBe(false);
  });

  it("negative control: an absent quote is never proven", () => {
    const row = proveQuote({
      claim,
      sources: [source("A completely different passage about England.")],
      citation: { source_id: "S1", quote: "The battle was fought in 1066" },
    });
    expect(row.proof.found).toBe(false);
    expect(row.proof.year).toBe(false);
    expect(row.discarded).toBe(true);
  });

  it("rejects citations to source ids outside the pack", () => {
    const rows = proveQuotes({
      claim,
      sources: [source("The battle was fought in 1066 near Hastings, England.")],
      citations: [
        { source_id: "S9", quote: "The battle was fought in 1066" },
        { source_id: "S1", quote: "The battle was fought in 1066" },
      ],
    });
    expect(rows[0].note).toBe("source_id_not_in_pack");
    expect(rows[0].discarded).toBe(true);
    expect(rows[1].proof.found).toBe(true);
  });

  it("detects place tokens in the quote or within four hundred normalized characters", () => {
    const filler = "x".repeat(360);
    const row = proveQuote({
      claim,
      sources: [source(`The battle was fought in 1066. ${filler} Hastings is in England.`)],
      citation: { source_id: "S1", quote: "The battle was fought in 1066" },
    });
    expect(row.proof.place).toBe(true);
  });

  it("does not count a distant place mention outside the proof window", () => {
    const filler = "x".repeat(900);
    const row = proveQuote({
      claim,
      sources: [source(`The battle was fought in 1066. ${filler} Hastings is in England.`)],
      citation: { source_id: "S1", quote: "The battle was fought in 1066" },
    });
    expect(row.proof.year).toBe(true);
    expect(row.proof.place).toBe(false);
  });

  it("normalizes text and extracts useful place tokens", () => {
    expect(normalizeProofText("  Hastings,  ENGLAND! ")).toBe("hastings england");
    expect(placeTokens("Hastings, England")).toContain("hastings");
    expect(placeTokens("Hastings, England")).toContain("england");
  });
});

describe("safeFetch SSRF guards", () => {
  const lookupPassthrough = async (host: string) => [{ address: host, family: host.includes(":") ? 6 : 4 }];

  it.each(["127.0.0.1", "10.0.0.1", "169.254.169.254"])("rejects forbidden IPv4 %s", async (ip) => {
    expect(isForbiddenIp(ip)).toBe(true);
    await expect(validateUrlSafety(`https://${ip}/`, lookupPassthrough)).rejects.toThrow("forbidden_ip");
  });

  it("rejects IPv6 loopback", async () => {
    expect(isForbiddenIp("::1")).toBe(true);
    await expect(validateUrlSafety("https://[::1]/", lookupPassthrough)).rejects.toThrow("forbidden_ip");
  });

  it("rejects a redirect hop whose target resolves to a private address", async () => {
    const chain = ["https://public.example/start", "https://10.0.0.1/landing"];
    const validateChain = async () => {
      for (const hop of chain) await validateUrlSafety(hop, lookupPassthrough);
    };
    await expect(validateChain()).rejects.toThrow("forbidden_ip");
  });

  it("rejects plain HTTP", async () => {
    await expect(validateUrlSafety("http://example.com/", lookupPassthrough)).rejects.toThrow("unsafe_protocol");
  });

  it("rejects an oversize body", () => {
    expect(() => assertBodySize(SAFE_FETCH_MAX_BYTES)).not.toThrow();
    expect(() => assertBodySize(SAFE_FETCH_MAX_BYTES + 1)).toThrow("body_too_large");
  });
});
