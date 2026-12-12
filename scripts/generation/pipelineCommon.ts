// EDQ-BUILD-NEWEVENTPIPE-1210-973 — shared script plumbing. Secrets are never printed.
import type { Pool } from "pg";
import type { EvidencePack } from "../../src/core/narrationGrounding";

export type Flags = Map<string, string | true>;
export function parseFlags(argv = process.argv.slice(2)): Flags {
  const out: Flags = new Map();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const eq = a.indexOf("=");
    if (eq > 2) out.set(a.slice(2, eq), a.slice(eq + 1));
    else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) out.set(a.slice(2), argv[++i]);
    else out.set(a.slice(2), true);
  }
  return out;
}
export function flagNumber(flags: Flags, name: string, fallback: number): number {
  const v = flags.get(name);
  if (v === undefined) return fallback;
  const n = Number(v === true ? NaN : v);
  return Number.isFinite(n) ? n : fallback;
}
export function flagIds(flags: Flags, name: string): string[] {
  const v = flags.get(name);
  if (!v || v === true) return [];
  return String(v).split(",").map((s) => s.trim()).filter(Boolean);
}
const sensitive = /KEY|SECRET|TOKEN|PASSWORD|CONNECTION|PRIVATE/i;
const secretValues = Object.entries(process.env).filter(([k,v]) => sensitive.test(k) && typeof v === "string" && v.length >= 8).map(([,v]) => v as string);
export function redact(text: string): string {
  let out = text;
  for (const v of secretValues) out = out.split(v).join("[REDACTED]");
  return out.replace(/sk-or-[A-Za-z0-9-]+/g,"[REDACTED]").replace(/Bearer\s+\S+/gi,"Bearer [REDACTED]").replace(/postgres(?:ql)?:\/\/\S+/gi,"[REDACTED]");
}
export function log(...args: unknown[]): void { console.log(args.map((a) => redact(String(a))).join(" ")); }
export function logError(...args: unknown[]): void { console.error(args.map((a) => redact(String(a))).join(" ")); }

export type CandidateRow = {
  id: string; status: string; wikidata_qid: string | null; wd_label: string | null; title: string | null;
  description: string | null; ai_prompt: string | null; negative_prompt: string | null;
  event_year: number | null; event_date: string | null; latitude: number | null; longitude: number | null;
  location_name: string | null; country: string | null; continent: string | null; category: string | null; theme: string | null;
  real_event: boolean; celebrity: boolean | null; hints: unknown; source_citations: any; checks: any; event_id: string | null;
};
export const CANDIDATE_COLS = `id,status,wikidata_qid,wd_label,title,description,ai_prompt,negative_prompt,event_year,event_date,latitude,longitude,location_name,country,continent,category,theme,real_event,celebrity,hints,source_citations,checks,event_id`;
export async function selectCandidates(pool: Pool, status: string, limit: number, ids: string[]): Promise<CandidateRow[]> {
  if (ids.length) {
    const qids = ids.filter((id) => /^Q\d+$/i.test(id));
    const uuids = ids.filter((id) => !/^Q\d+$/i.test(id));
    const r = await pool.query(`SELECT ${CANDIDATE_COLS} FROM generation_candidates WHERE (id=ANY($1::uuid[]) OR wikidata_qid=ANY($2::text[])) AND status=$3 ORDER BY created_at`, [uuids,qids,status]);
    return r.rows;
  }
  const era = `case when event_year < 0 then 'BCE' when event_year <= 999 then '0-999' when event_year <= 1499 then '1000-1499' when event_year <= 1799 then '1500-1799' when event_year <= 1899 then '1800-1899' when event_year <= 1949 then '1900-1949' else '1950+' end`;
  const r = await pool.query(
    `SELECT ${CANDIDATE_COLS}, count(*) over (partition by ${era}, coalesce(continent,'unknown')) as cell_n
     FROM generation_candidates WHERE status=$1
     ORDER BY cell_n asc, coalesce(continent,'unknown'), event_year, created_at LIMIT $2`, [status,limit]);
  return r.rows.map(({cell_n: _cell_n, ...row}) => row);
}
export function evidencePack(row: CandidateRow): EvidencePack {
  const citations = row.source_citations && typeof row.source_citations === "object" ? row.source_citations : {};
  const reverse = citations.reverse_geocode && typeof citations.reverse_geocode === "object" ? citations.reverse_geocode : {};
  return {
    title: row.wd_label ?? row.title ?? row.wikidata_qid ?? "untitled event",
    year: row.event_year ?? 0,
    eventDate: row.event_date,
    locationName: row.location_name ?? reverse.display_name ?? row.country,
    country: row.country,
    continent: row.continent,
    statementExcerpt: citations.statement_excerpt,
    extracts: citations.extracts && typeof citations.extracts === "object" ? citations.extracts : {},
  };
}
export function factsLocked(row: CandidateRow): boolean {
  const gates = row.checks?.gates;
  return !!gates && ["G1","G2","G3","G4","G5"].every((g) => gates[g]?.ok === true);
}
export async function writeCandidateState(pool: Pool, row: CandidateRow, patch: Record<string, unknown>): Promise<void> {
  const checks = { ...(row.checks && typeof row.checks === "object" ? row.checks : {}), ...(patch.checksPatch as object | undefined) };
  delete patch.checksPatch;
  const keys = Object.keys(patch);
  const sets = keys.map((k,i) => `${k}=$${i+2}`).join(", ");
  const params = [row.id, ...keys.map((k) => Array.isArray(patch[k]) || (patch[k] !== null && typeof patch[k] === "object") ? JSON.stringify(patch[k]) : patch[k])];
  await pool.query(`UPDATE generation_candidates SET ${sets}${sets?", ":""}checks=$${keys.length+2}, updated_at=now() WHERE id=$1`, [...params, JSON.stringify(checks)]);
}
export function safeJsonArray<T>(value: unknown): T[] { return Array.isArray(value) ? value as T[] : []; }

export type StructuredCallResult = { ok: boolean; text: string; costUsd: number; error: string | null; status: number };
export async function callStructuredOpenRouter(input: {
  apiKey: string;
  model: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  schemaName: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
}): Promise<StructuredCallResult> {
  try {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${input.apiKey}`, "X-Title": "GH-new-event-pipeline" },
      body: JSON.stringify({
        model: input.model,
        messages: input.messages,
        temperature: 0,
        max_tokens: input.maxTokens ?? 3000,
        tools: [{ type: "function", function: { name: input.schemaName, description: "Submit the complete structured answer.", parameters: input.schema } }],
        tool_choice: { type: "function", function: { name: input.schemaName } },
      }),
      signal: AbortSignal.timeout(60000),
    });
    const body = await response.json().catch(() => null) as any;
    const cost = typeof body?.usage?.cost === "number" ? body.usage.cost : 0;
    if (!response.ok) return { ok: false, text: "", costUsd: cost, error: `openrouter_http_${response.status}`, status: response.status };
    const args = body?.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
    if (typeof args !== "string" || args.length === 0) return { ok: false, text: "", costUsd: cost, error: "tool_arguments_missing", status: response.status };
    return { ok: true, text: args, costUsd: cost, error: null, status: response.status };
  } catch (err) {
    return { ok: false, text: "", costUsd: 0, error: err instanceof Error && err.name === "AbortError" ? "timeout" : "network", status: 0 };
  }
}
