// EDQ-BUILD-NEWEVENTPIPE-1210-973 — mechanical evidence-only narration gates.
// Pure module: no I/O, no env, no clock.

export type EvidencePack = {
  title: string;
  year: number;
  eventDate?: string | null;
  locationName?: string | null;
  country?: string | null;
  continent?: string | null;
  statementExcerpt?: string | null;
  extracts?: Record<string, string | null | undefined>;
};

export type CandidateHint = {
  tier: number;
  type: "when" | "where";
  content: string;
  metadata?: Record<string, unknown> | null;
};

export type NarrationDraft = {
  description: string;
  hints: CandidateHint[];
  imagePrompt: string;
  negativePrompt: string;
  theme?: string | null;
  category?: string | null;
};

export type GroundingResult = {
  ok: boolean;
  reasons: string[];
  descriptionWords: number;
  normalizedEvidence: string;
};

export function normalizeEvidenceText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  if (n % 10 === 1) return `${n}st`;
  if (n % 10 === 2) return `${n}nd`;
  if (n % 10 === 3) return `${n}rd`;
  return `${n}th`;
}

export function centuryLabel(year: number): string {
  if (year < 0) return `${ordinal(Math.floor((Math.abs(year) - 1) / 100) + 1)} century BCE`;
  return `${ordinal(Math.floor((Math.max(year, 1) - 1) / 100) + 1)} century`;
}

export function decadeLabel(year: number): string {
  const decade = Math.floor(Math.abs(year) / 10) * 10;
  return year < 0 ? `${decade}s BCE` : `${decade}s`;
}

export function formatEventDateEvidence(eventDate: string | null | undefined, year: number): string {
  if (!eventDate) return year < 0 ? `${Math.abs(year)} BCE` : String(year);
  const m = /^([+-]?)(\d+)-(\d\d)-(\d\d)T/.exec(eventDate);
  if (!m) return year < 0 ? `${Math.abs(year)} BCE` : String(year);
  const y = Number(m[2]);
  const month = Number(m[3]);
  const day = Number(m[4]);
  const names = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const suffix = m[1] === "-" || year < 0 ? " BCE" : "";
  return `${day} ${names[month - 1] ?? ""} ${y}${suffix}`.replace(/\s+/g, " ").trim();
}

export function buildEvidenceCorpus(pack: EvidencePack): string {
  const yearText = pack.year < 0 ? `${Math.abs(pack.year)} BCE` : String(pack.year);
  const parts = [
    pack.title,
    String(pack.year),
    yearText,
    centuryLabel(pack.year),
    decadeLabel(pack.year),
    formatEventDateEvidence(pack.eventDate, pack.year),
    pack.eventDate ?? "",
    pack.locationName ?? "",
    pack.country ?? "",
    pack.continent ?? "",
    pack.statementExcerpt ?? "",
    ...Object.values(pack.extracts ?? {}).filter((v): v is string => typeof v === "string"),
  ];
  return normalizeEvidenceText(parts.join("\n"));
}

export function wordCount(text: string): number {
  const normalized = normalizeEvidenceText(text);
  return normalized ? normalized.split(" ").length : 0;
}

const GENERIC_CAPITALIZED = new Set([
  "the","a","an","in","on","at","during","after","before","by","for","from","to","of","and","or","but","with","without","it","this","that","these","those","people","local","residents","witnesses","documentary","photograph","no","visible","photorealistic","historically","accurate","natural","consistent","any","seven","near","grey","eight","nine","ten","one","two","three","four","five","six","first","second","third","fourth","fifth","sixth","seventh","eighth","ninth","tenth","eleventh","twelfth","thirteenth","fourteenth","fifteenth","sixteenth","seventeenth","eighteenth","nineteenth","twentieth","century","decade","year","years"
]);

function properNounPhrases(text: string): string[] {
  const out = new Set<string>();
  const re = /(?:^|[\s“"‘'(\[])([A-Z][\p{L}’'-]*(?:\s+(?:of|de|van|von|the|[A-Z][\p{L}’'-]*)){0,5})/gu;
  for (const match of text.matchAll(re)) {
    let phrase = (match[1] ?? "").trim().replace(/\s+/g, " ");
    while (phrase) {
      const first = normalizeEvidenceText(phrase.split(" ")[0] ?? "");
      if (!GENERIC_CAPITALIZED.has(first)) break;
      phrase = phrase.split(" ").slice(1).join(" ");
    }
    if (!phrase || /^[\p{Ll}\d]/u.test(phrase)) continue;
    const words = phrase.split(" ").filter((w) => w.length > 0);
    if (words.length === 1 && normalizeEvidenceText(words[0]).length < 4) continue;
    out.add(phrase);
  }
  return [...out];
}

function phraseInEvidence(phrase: string, normalizedEvidence: string): boolean {
  const normalized = normalizeEvidenceText(phrase);
  if (!normalized) return true;
  if (normalizedEvidence.includes(normalized)) return true;
  // Multiword names can be reordered only in evidence-copying ways we do not
  // accept; a single-token proper noun must still be an exact token.
  return normalized.split(" ").length === 1 && normalizedEvidence.split(" ").includes(normalized);
}

function numberTokens(text: string): string[] {
  return [...new Set((text.match(/(?<![\p{L}\d])\d+(?:\.\d+)?(?![\p{L}\d])/gu) ?? []))];
}

function validateTextGrounding(text: string, normalizedEvidence: string, field: string, reasons: string[]): void {
  for (const n of numberTokens(text)) {
    if (!normalizedEvidence.split(" ").includes(n) && !normalizedEvidence.includes(n)) {
      reasons.push(`grounding_missing_number:${field}:${n}`);
    }
  }
  for (const phrase of properNounPhrases(text)) {
    if (!phraseInEvidence(phrase, normalizedEvidence)) {
      reasons.push(`grounding_missing_proper_noun:${field}:${phrase.slice(0, 80)}`);
    }
  }
}

export function quoteExistsInEvidence(quote: string, evidenceTextNormalized: string): boolean {
  const normalized = normalizeEvidenceText(quote);
  return normalized.split(" ").length >= 4 && evidenceTextNormalized.includes(normalized);
}

export function validateNarrationDraft(draft: NarrationDraft, pack: EvidencePack): GroundingResult {
  const reasons: string[] = [];
  const normalizedEvidence = buildEvidenceCorpus(pack);
  const words = wordCount(draft.description);
  if (words < 60 || words > 90) reasons.push(`description_word_count_${words}_outside_60_90`);
  validateTextGrounding(draft.description, normalizedEvidence, "description", reasons);
  for (const hint of draft.hints) {
    validateTextGrounding(hint.content, normalizedEvidence, `hint_${hint.type}_${hint.tier}`, reasons);
  }
  validateTextGrounding(draft.imagePrompt, normalizedEvidence, "image_prompt", reasons);
  const negative = normalizeEvidenceText(draft.negativePrompt);
  if (!negative) reasons.push("negative_prompt_empty");
  for (const required of ["text", "signage", "logo", "flag", "insignia", "modern objects"]) {
    if (!negative.includes(required)) reasons.push(`negative_prompt_missing_${required.replace(/\s+/g, "_")}`);
  }
  const positive = normalizeEvidenceText(draft.imagePrompt);
  if (!positive.includes("documentary photograph")) reasons.push("image_prompt_style_not_documentary");
  if (positive.includes("readable text") && !positive.includes("no readable text")) {
    reasons.push("image_prompt_allows_readable_text");
  }
  const pairs = new Set<string>();
  for (const hint of draft.hints) {
    if (!Number.isInteger(hint.tier) || hint.tier < 1 || hint.tier > 5) reasons.push(`hint_tier_invalid:${hint.tier}`);
    if (hint.type !== "when" && hint.type !== "where") reasons.push(`hint_type_invalid:${String(hint.type)}`);
    const key = `${hint.type}:${hint.tier}`;
    if (pairs.has(key)) reasons.push(`hint_duplicate:${key}`);
    pairs.add(key);
    if (!hint.content.trim()) reasons.push(`hint_empty:${key}`);
  }
  for (const type of ["when", "where"] as const) {
    for (let tier = 1; tier <= 5; tier += 1) {
      if (!pairs.has(`${type}:${tier}`)) reasons.push(`hint_missing:${type}:${tier}`);
    }
  }
  return { ok: reasons.length === 0, reasons, descriptionWords: words, normalizedEvidence };
}

export function extractJsonObject(text: string): unknown | null {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "").trim();
  try { return JSON.parse(trimmed); } catch { /* fall through */ }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(trimmed.slice(start, end + 1)); } catch { return null; }
}
