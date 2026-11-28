import { containsYear } from "./factLock";
import type { VerifyClaim } from "./verifyTypes";

export type VerifyEvidenceSource = {
  id: string;
  url: string;
  domain: string;
  family: string;
  text: string;
  lang?: string;
};

export type VerifyCitation = {
  source_id: string;
  quote: string;
};

export type VerifyQuoteProof = {
  found: boolean;
  year: boolean;
  place: boolean;
};

export type ProvenQuote = {
  source_id: string;
  url: string;
  domain: string;
  family: string;
  quote: string;
  proof: VerifyQuoteProof;
  discarded: boolean;
  note: string | null;
  context: string;
};

const GENERIC_PLACE_WORDS = new Set([
  "city",
  "town",
  "village",
  "country",
  "kingdom",
  "empire",
  "republic",
  "province",
  "county",
  "state",
  "region",
  "place",
]);

export function normalizeProofText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{P}]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

function wordCount(value: string): number {
  const normalized = normalizeProofText(value);
  return normalized === "" ? 0 : normalized.split(" ").length;
}

function quoteSegments(quote: string): string[] {
  return quote
    .split(/(?:\.\.\.|…)/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function tokenInText(text: string, token: string): boolean {
  if (!token) return false;
  return new RegExp(`(^| )${escapeRe(token)}( |$)`, "u").test(text);
}

export function placeTokens(place: string | null): string[] {
  if (!place) return [];
  const out = new Set<string>();
  const full = normalizeProofText(place);
  if (full.length >= 4) out.add(full);
  for (const part of place.split(/[,;()]/u)) {
    const normalizedPart = normalizeProofText(part);
    if (normalizedPart.length >= 4 && !GENERIC_PLACE_WORDS.has(normalizedPart)) {
      out.add(normalizedPart);
    }
    for (const word of normalizedPart.split(" ")) {
      if (word.length >= 4 && !GENERIC_PLACE_WORDS.has(word)) out.add(word);
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}

function locateSegments(sourceText: string, quote: string): { start: number; end: number } | null {
  const source = normalizeProofText(sourceText);
  const segments = quoteSegments(quote);
  if (segments.length === 0) return null;
  let cursor = 0;
  let first = -1;
  let lastEnd = -1;
  for (const segment of segments) {
    if (wordCount(segment) < 4) return null;
    const normalizedSegment = normalizeProofText(segment);
    if (!normalizedSegment) return null;
    const index = source.indexOf(normalizedSegment, cursor);
    if (index < 0) return null;
    if (first < 0) first = index;
    lastEnd = index + normalizedSegment.length;
    cursor = lastEnd;
  }
  return { start: first, end: lastEnd };
}

function contextAround(sourceText: string, location: { start: number; end: number } | null, radius = 400): string {
  const normalized = normalizeProofText(sourceText);
  if (!location) return "";
  return normalized.slice(Math.max(0, location.start - radius), Math.min(normalized.length, location.end + radius));
}

export function proveQuote(input: {
  claim: Pick<VerifyClaim, "year" | "place">;
  sources: readonly VerifyEvidenceSource[];
  citation: VerifyCitation;
  lang?: string;
}): ProvenQuote {
  const source = input.sources.find((row) => row.id === input.citation.source_id);
  const quote = input.citation.quote.trim();
  if (!source) {
    return {
      source_id: input.citation.source_id,
      url: "",
      domain: "",
      family: "",
      quote,
      proof: { found: false, year: false, place: false },
      discarded: true,
      note: "source_id_not_in_pack",
      context: "",
    };
  }

  const location = quote ? locateSegments(source.text, quote) : null;
  const context = contextAround(source.text, location);
  const quoteNormalized = normalizeProofText(quote);
  const tokens = placeTokens(input.claim.place);
  const place =
    location !== null &&
    tokens.some((token) => tokenInText(quoteNormalized, token) || tokenInText(context, token));
  const year =
    location !== null && containsYear(quote, input.claim.year, input.lang ?? source.lang ?? "en");
  const found = location !== null;

  return {
    source_id: source.id,
    url: source.url,
    domain: source.domain,
    family: source.family,
    quote,
    proof: { found, year, place },
    discarded: !found,
    note: found ? null : "quote_not_found",
    context,
  };
}

export function proveQuotes(input: {
  claim: Pick<VerifyClaim, "year" | "place">;
  sources: readonly VerifyEvidenceSource[];
  citations: readonly VerifyCitation[];
  lang?: string;
}): ProvenQuote[] {
  const seen = new Set<string>();
  const out: ProvenQuote[] = [];
  for (const citation of input.citations) {
    const key = `${citation.source_id}\n${citation.quote}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(proveQuote({ ...input, citation }));
  }
  return out;
}
