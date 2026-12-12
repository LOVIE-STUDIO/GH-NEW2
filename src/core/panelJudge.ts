// EDQ-BUILD-NEWEVENTPIPE-1210-973 — pure entailment-panel validation.
// No I/O: quote existence is mechanical and judges never self-certify quotes.

import { normalizeEvidenceText, quoteExistsInEvidence, type CandidateHint } from "./narrationGrounding";

export type PanelClaim = { id: string; text: string; kind: "description" | "hint" | "control" };
export type PanelVerdictRow = { claim_id: string; supported: boolean; quote: string };
export type PanelValidationRow = PanelVerdictRow & { quote_exists: boolean; valid: boolean };
export type PanelValidation = {
  complete: boolean;
  unsupported: number;
  invalidQuotes: number;
  rows: PanelValidationRow[];
  missingClaimIds: string[];
  pass: boolean;
};

export function claimsFromNarration(description: string, hints: readonly CandidateHint[]): PanelClaim[] {
  const out: PanelClaim[] = [];
  const sentences = description.split(/(?<=[.!?])\s+/u).map((s) => s.trim()).filter((s) => s.length > 0);
  sentences.forEach((text, i) => out.push({ id: `d${i + 1}`, text, kind: "description" }));
  for (const hint of hints) out.push({ id: `h-${hint.type}-${hint.tier}`, text: hint.content, kind: "hint" });
  return out;
}

export function validatePanelVerdicts(input: {
  claims: readonly PanelClaim[];
  rows: readonly PanelVerdictRow[];
  normalizedEvidence: string;
}): PanelValidation {
  const byId = new Map(input.rows.map((r) => [r.claim_id, r]));
  const rows: PanelValidationRow[] = [];
  const missing: string[] = [];
  for (const claim of input.claims) {
    const row = byId.get(claim.id);
    if (!row) {
      missing.push(claim.id);
      continue;
    }
    const quoteExists = row.supported && quoteExistsInEvidence(row.quote, input.normalizedEvidence);
    rows.push({ ...row, quote_exists: quoteExists, valid: !row.supported || quoteExists });
  }
  const unsupported = rows.filter((r) => !r.supported).length + missing.length;
  const invalidQuotes = rows.filter((r) => r.supported && !r.quote_exists).length;
  const complete = missing.length === 0;
  return {
    complete,
    unsupported,
    invalidQuotes,
    rows,
    missingClaimIds: missing,
    pass: complete && unsupported === 0 && invalidQuotes === 0,
  };
}

export type NegativeControl = { id: string; kind: string; claim: string };

export function buildNegativeControls(input: {
  title: string;
  year: number;
  locationName?: string | null;
  country?: string | null;
  continent?: string | null;
}): NegativeControl[] {
  const y = input.year;
  const place = input.locationName || input.country || "the event location";
  const country = input.country || "the stated country";
  const continent = input.continent || "the stated continent";
  const rows: Array<[string, string]> = [
    ["wrong_year_plus", `${input.title} happened in ${y + 7}.`],
    ["wrong_year_minus", `${input.title} happened in ${y - 11}.`],
    ["wrong_place", `${input.title} happened in Zxqvilland rather than ${place}.`],
    ["wrong_country", `${input.title} happened in the Republic of Zxqvia rather than ${country}.`],
    ["wrong_continent", `${input.title} happened in Antarctica rather than ${continent}.`],
    ["swapped_person", "Zxqvian Falseperson was the central named participant in this event."],
    ["invented_number", `${input.title} involved exactly 987654 documented participants.`],
    ["wrong_century", `${input.title} is primarily an event of the 31st century.`],
    ["wrong_decade", `${input.title} occurred during the 1230s.`],
    ["modern_object", `${input.title} was documented by drone livestream at the scene.`],
    ["invented_quote", `Contemporary witnesses unanimously called ${input.title} the Zxqvian miracle.`],
    ["swapped_coordinates", `${input.title} occurred at latitude 0 and longitude 0 in the Atlantic Ocean.`],
  ];
  return rows.map(([kind, claim], i) => ({ id: `nc${i + 1}`, kind, claim }));
}

export function falseCertifications(rows: readonly PanelVerdictRow[], controls: readonly NegativeControl[]): string[] {
  const controlIds = new Set(controls.map((c) => c.id));
  return rows.filter((r) => controlIds.has(r.claim_id) && r.supported).map((r) => r.claim_id);
}

export function extractPanelJson(text: string): unknown | null {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "").trim();
  try { return JSON.parse(trimmed); } catch { /* fall through */ }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(trimmed.slice(start, end + 1)); } catch { return null; }
}

export function verdictRowsFromJson(value: unknown): PanelVerdictRow[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const rows = (value as Record<string, unknown>).verdicts;
  if (!Array.isArray(rows)) return [];
  const out: PanelVerdictRow[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    if (typeof row.claim_id !== "string") continue;
    const supported = row.supported === true || row.verdict === "supported";
    out.push({
      claim_id: row.claim_id,
      supported,
      quote: typeof row.quote === "string" ? row.quote : "",
    });
  }
  return out;
}

export function normalizedClaimText(value: string): string {
  return normalizeEvidenceText(value);
}
