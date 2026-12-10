// EDQ-BUILD-FIXTRUEEVENTS-1210-972
// Description correction tiers. Tier 1 is a deterministic token substitution.
// Tier 2 is only a validator for staged human/CTO audit text; it is never an
// auto-apply path.

export type DescriptionEventFacts = {
  title: string;
  description: string | null;
  event_year: number;
};

export type DescriptionPlaceFacts = {
  display_name?: string | null;
  country?: string | null;
};

function normalizeSpaces(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function normalizeKey(value: string | null | undefined): string {
  return normalizeSpaces(String(value ?? "")).toLowerCase();
}

function yearTokenRegExp(year: number, flags = ""): RegExp | null {
  const digits = String(Math.abs(Math.trunc(year)));
  if (digits.length < 3 || digits.length > 4) return null;
  return new RegExp(`(^|[^0-9])${digits}(?=[^0-9]|$)`, flags);
}

export function descriptionContainsYearToken(text: string, year: number): boolean {
  return yearTokenRegExp(year)?.test(text) ?? false;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function phraseOccurrences(text: string, phrase: string): number {
  const normalized = normalizeSpaces(phrase);
  if (normalized === "") return 0;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(normalized)}(?=[^\\p{L}\\p{N}]|$)`, "gu");
  return [...text.matchAll(re)].length;
}

function replaceSinglePhrase(text: string, before: string, after: string): string | null {
  const phrase = normalizeSpaces(before);
  if (phrase === "" || phraseOccurrences(text, phrase) !== 1) return null;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(phrase)}(?=[^\\p{L}\\p{N}]|$)`, "u");
  return text.replace(re, (_match, prefix) => `${prefix}${normalizeSpaces(after)}`);
}

function replaceYearTokens(text: string, beforeYear: number, afterYear: number): string | null {
  const re = yearTokenRegExp(beforeYear, "g");
  if (re === null || !re.test(text)) return null;
  re.lastIndex = 0;
  const newDigits = String(Math.abs(Math.trunc(afterYear)));
  return text.replace(re, (_match, prefix) => `${prefix}${newDigits}`);
}

/**
 * Build the only auto-appliable corrected description: the stored description
 * after a complete mechanical old-year swap plus, when a place correction is
 * present, exactly one unambiguous display-name swap or exactly one
 * unambiguous country swap. If a place token is present ambiguously, no tier-1
 * correction exists.
 */
export function mechanicalDescriptionCorrection(
  before: DescriptionEventFacts,
  afterYear: number,
  beforePlace?: DescriptionPlaceFacts | null,
  afterPlace?: DescriptionPlaceFacts | null,
): string | null {
  if (before.description == null) return null;
  const swapped = replaceYearTokens(normalizeSpaces(before.description), before.event_year, afterYear);
  if (swapped === null) return null;

  const oldDisplay = normalizeSpaces(beforePlace?.display_name ?? "");
  const newDisplay = normalizeSpaces(afterPlace?.display_name ?? "");
  const oldCountry = normalizeSpaces(beforePlace?.country ?? "");
  const newCountry = normalizeSpaces(afterPlace?.country ?? "");

  if (oldDisplay !== "" && newDisplay !== "" && normalizeKey(oldDisplay) !== normalizeKey(newDisplay)) {
    const count = phraseOccurrences(swapped, oldDisplay);
    if (count > 1) return null;
    if (count === 1) {
      const out = replaceSinglePhrase(swapped, oldDisplay, newDisplay);
      if (out === null) return null;
      return out;
    }
  }

  if (oldCountry !== "" && newCountry !== "" && normalizeKey(oldCountry) !== normalizeKey(newCountry)) {
    const count = phraseOccurrences(swapped, oldCountry);
    if (count > 1) return null;
    if (count === 1) {
      const out = replaceSinglePhrase(swapped, oldCountry, newCountry);
      if (out === null) return null;
      return out;
    }
  }

  return swapped;
}

function sentenceCount(text: string): number {
  return normalizeSpaces(text).split(/[.!?]+(?=\s|$)/).map((part) => part.trim()).filter((part) => part !== "").length;
}

function numberTokens(text: string): string[] {
  return text.match(/(?<![0-9])\d+(?:\.\d+)?(?![0-9])/g) ?? [];
}

function containsNumericToken(corpus: string, token: string): boolean {
  const re = new RegExp(`(^|[^0-9])${escapeRegExp(token)}(?=[^0-9]|$)`);
  return re.test(corpus);
}

function capitalizedTokens(text: string): string[] {
  const tokens: string[] = [];
  const re = /\p{Lu}[\p{L}'’-]*/gu;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const before = text.slice(0, match.index);
    const sentenceBoundary = Math.max(before.lastIndexOf("."), before.lastIndexOf("!"), before.lastIndexOf("?"));
    const sentencePrefix = sentenceBoundary < 0 ? before : before.slice(sentenceBoundary + 1);
    const firstWordInSentence = !/\p{L}/u.test(sentencePrefix);
    if (!firstWordInSentence) tokens.push(match[0]);
  }
  return tokens;
}

function containsWord(corpus: string, word: string): boolean {
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(word)}(?=[^\\p{L}\\p{N}]|$)`, "iu");
  return re.test(corpus);
}

function stalePlaceToken(text: string, oldPlace: DescriptionPlaceFacts | null | undefined, newPlace: DescriptionPlaceFacts | null | undefined): boolean {
  for (const [oldValue, newValue] of [
    [oldPlace?.display_name, newPlace?.display_name],
    [oldPlace?.country, newPlace?.country],
  ] as const) {
    const oldKey = normalizeKey(oldValue);
    if (oldKey === "" || oldKey === normalizeKey(newValue)) continue;
    const tokens = [String(oldValue)];
    const firstSegment = normalizeSpaces(String(oldValue).split(",")[0] ?? "");
    if (firstSegment !== "" && normalizeKey(firstSegment) !== normalizeKey(newValue)) tokens.push(firstSegment);
    if (tokens.some((token) => phraseOccurrences(text, token) > 0)) return true;
  }
  return false;
}

/**
 * Deterministic grounding gate for tier-2 text. It intentionally validates
 * provenance, not prose quality: every numeric token and every capitalized
 * non-sentence-initial token must occur in the verifier quotes or in the
 * corrected title/year/place facts. Old-year/old-place tokens are forbidden.
 */
export function validateGroundedDescription(input: {
  text: string;
  originalDescription: string | null;
  title: string;
  year: number;
  place?: DescriptionPlaceFacts | null;
  oldYear?: number | null;
  oldPlace?: DescriptionPlaceFacts | null;
  quotes: string[];
}): { ok: true } | { ok: false; reason: string } {
  const text = normalizeSpaces(input.text);
  if (text === "") return { ok: false, reason: "empty_description" };
  const originalSentences = sentenceCount(input.originalDescription ?? "");
  const allowedSentences = Math.max(3, originalSentences);
  if (sentenceCount(text) > allowedSentences) return { ok: false, reason: "too_many_sentences" };
  if (input.oldYear != null && input.oldYear !== input.year && descriptionContainsYearToken(text, input.oldYear)) {
    return { ok: false, reason: "stale_old_year" };
  }
  if (stalePlaceToken(text, input.oldPlace, input.place)) return { ok: false, reason: "stale_old_place" };

  const authoritative = [
    input.title,
    input.place?.display_name ?? "",
    input.place?.country ?? "",
    String(Math.abs(Math.trunc(input.year))),
  ].join("\n");
  const quoteCorpus = input.quotes.join("\n");
  const corpus = `${quoteCorpus}\n${authoritative}`;

  for (const token of numberTokens(text)) {
    if (!containsNumericToken(corpus, token)) return { ok: false, reason: "unsourced_number" };
  }
  for (const token of capitalizedTokens(text)) {
    if (!containsWord(corpus, token)) return { ok: false, reason: "unsourced_proper_noun" };
  }
  return { ok: true };
}
