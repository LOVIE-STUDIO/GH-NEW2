import { Pool } from "pg";
import { FACT_CHECK_VERDICTS } from "../../../src/core/eventReliability";
import { proveQuotes, type ProvenQuote, type VerifyCitation } from "../../../src/core/quoteProof";
import {
  decideConsensus,
  shouldRunTieBreak,
  type VerifyConsensusResult,
  type VerifyModelAssessment,
} from "../../../src/core/verifyConsensus";
import { selectCellRoundRobin, type VerifySelectionCandidate } from "../../../src/core/verifySelect";
import { VERIFY_PROTOCOL, type VerifyClaim, type VerifyResult } from "../../../src/core/verifyTypes";
import { retrieveEvidence, type AdapterRunStatus, type RetrievalBundle } from "./retrieval";
import {
  ModelCircuitBreakers,
  assertWithinCallCaps,
  callOpenRouter,
  effectiveDailyCapCalls,
  type OpenRouterCatalogModel,
} from "./openrouter";
import { pickVerifyModels, supportsResponseJson, type PickedVerifyModels } from "./modelPicker";

export type VerifyModels = NonNullable<PickedVerifyModels>;

export type ModelInvocation = {
  role: "A" | "B" | "C";
  model: string;
  verdict: string;
  cost_usd: number;
  latency_ms: number;
  error_class: string | null;
};

export type VerifyExecution = {
  result: VerifyResult;
  retrieval: RetrievalBundle;
  proven: ProvenQuote[];
  consensus: VerifyConsensusResult;
  assessments: { a: VerifyModelAssessment | null; b: VerifyModelAssessment | null; c: VerifyModelAssessment | null };
  invocations: ModelInvocation[];
  adapterStatuses: AdapterRunStatus[];
  halt_reason: string | null;
};

export class VerifyHaltError extends Error {
  haltReason: string;

  constructor(reason: string) {
    super(reason);
    this.haltReason = reason;
  }
}

export class VerifyDeferError extends Error {
  constructor() {
    super("defer_429");
  }
}

type RoleCallResult = {
  assessment: VerifyModelAssessment | null;
  invocation: ModelInvocation;
  halt_reason: string | null;
  defer: boolean;
  calls: number;
};

const VERDICT_SET = new Set<string>(FACT_CHECK_VERDICTS);
const WRONG_SET = new Set(["FALSE", "WRONG_YEAR", "WRONG_PLACE", "MISNAMED", "NOT_REAL"]);

function boolOrNull(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function cleanCorrected(value: unknown): { year?: number; title?: string; place?: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const out: { year?: number; title?: string; place?: string } = {};
  if (typeof row.year === "number" && Number.isInteger(row.year)) out.year = row.year;
  if (typeof row.title === "string" && row.title.trim()) out.title = row.title.trim();
  if (typeof row.place === "string" && row.place.trim()) out.place = row.place.trim();
  return Object.keys(out).length > 0 ? out : null;
}

function extractJsonObject(text: string): unknown | null {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "").trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function citationsFrom(value: unknown): VerifyCitation[] {
  if (!Array.isArray(value)) return [];
  const out: VerifyCitation[] = [];
  for (const row of value) {
    if (!row || typeof row !== "object") continue;
    const sourceId = (row as { source_id?: unknown }).source_id;
    const quote = (row as { quote?: unknown }).quote;
    if (typeof sourceId !== "string" || typeof quote !== "string") continue;
    const trimmed = quote.trim();
    if (!trimmed || trimmed.split(/\s+/u).length > 25) continue;
    out.push({ source_id: sourceId, quote: trimmed });
  }
  return out;
}

function assessmentFromJson(role: "A" | "B" | "C", value: unknown): (VerifyModelAssessment & { evidence?: VerifyCitation[]; reason?: string }) | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.verdict !== "string") return null;
  const verdict = row.verdict.trim().toUpperCase();
  if (!VERDICT_SET.has(verdict) && verdict !== "INSUFFICIENT") return null;
  return {
    role,
    verdict,
    title_ok: boolOrNull(row.title_ok),
    year_ok: boolOrNull(row.year_ok),
    place_ok: boolOrNull(row.place_ok),
    corrected: cleanCorrected(row.corrected),
    evidence: citationsFrom(row.evidence),
    reason: typeof row.reason === "string" ? row.reason.slice(0, 300) : undefined,
  };
}

function transportedCall(result: { status: number; error_class: string | null }): number {
  if (result.error_class === "circuit_open" || result.error_class === "paid_model_refused" || result.error_class === "nonzero_price_refused") return 0;
  return 1;
}

async function callModelRole(input: {
  apiKey: string;
  model: OpenRouterCatalogModel;
  role: "A" | "B" | "C";
  messages: { role: "system" | "user"; content: string }[];
  breakers: ModelCircuitBreakers;
}): Promise<RoleCallResult> {
  let calls = 0;
  let latency = 0;
  let cost = 0;
  const first = await callOpenRouter({
    apiKey: input.apiKey,
    catalogModel: input.model,
    messages: input.messages,
    maxTokens: 1200,
    json: supportsResponseJson(input.model),
    breakers: input.breakers,
  });
  calls += transportedCall(first);
  latency += first.latency_ms;
  cost += first.cost_usd;
  if (first.halt_reason) {
    return {
      assessment: null,
      invocation: { role: input.role, model: input.model.id, verdict: "", cost_usd: cost, latency_ms: latency, error_class: first.error_class },
      halt_reason: first.halt_reason,
      defer: false,
      calls,
    };
  }
  if (first.defer) {
    return {
      assessment: null,
      invocation: { role: input.role, model: input.model.id, verdict: "", cost_usd: cost, latency_ms: latency, error_class: first.error_class },
      halt_reason: null,
      defer: true,
      calls,
    };
  }
  if (!first.ok) {
    return {
      assessment: null,
      invocation: { role: input.role, model: input.model.id, verdict: "", cost_usd: cost, latency_ms: latency, error_class: first.error_class },
      halt_reason: null,
      defer: false,
      calls,
    };
  }

  let parsed = extractJsonObject(first.text);
  let assessment = assessmentFromJson(input.role, parsed);
  if (!assessment) {
    const retryMessages = [
      ...input.messages,
      { role: "user" as const, content: "Return JSON only. No markdown, no explanation, exactly one JSON object." },
    ];
    const second = await callOpenRouter({
      apiKey: input.apiKey,
      catalogModel: input.model,
      messages: retryMessages,
      maxTokens: 1200,
      json: supportsResponseJson(input.model),
      breakers: input.breakers,
    });
    calls += transportedCall(second);
    latency += second.latency_ms;
    cost += second.cost_usd;
    if (second.halt_reason) {
      return {
        assessment: null,
        invocation: { role: input.role, model: input.model.id, verdict: "", cost_usd: cost, latency_ms: latency, error_class: second.error_class },
        halt_reason: second.halt_reason,
        defer: false,
        calls,
      };
    }
    if (second.defer) {
      return {
        assessment: null,
        invocation: { role: input.role, model: input.model.id, verdict: "", cost_usd: cost, latency_ms: latency, error_class: second.error_class },
        halt_reason: null,
        defer: true,
        calls,
      };
    }
    if (second.ok) {
      parsed = extractJsonObject(second.text);
      assessment = assessmentFromJson(input.role, parsed);
    }
  }

  if (!assessment) {
    return {
      assessment: null,
      invocation: { role: input.role, model: input.model.id, verdict: "", cost_usd: cost, latency_ms: latency, error_class: "bad_json" },
      halt_reason: null,
      defer: false,
      calls,
    };
  }
  return {
    assessment,
    invocation: { role: input.role, model: input.model.id, verdict: assessment.verdict, cost_usd: cost, latency_ms: latency, error_class: null },
    halt_reason: null,
    defer: false,
    calls,
  };
}

function claimForPrompt(claim: VerifyClaim): Record<string, unknown> {
  return {
    ref: claim.ref,
    title: claim.title,
    year: claim.year,
    place: claim.place,
    description: claim.description,
  };
}

function readerPrompt(claim: VerifyClaim, bundle: RetrievalBundle): { role: "system" | "user"; content: string }[] {
  const pack = bundle.sources.map((source) => ({ id: source.id, family: source.family, url: source.url, text: source.text }));
  return [
    {
      role: "system",
      content:
        "You are reader A in a strict fact verifier. Use only the supplied evidence pack, never outside knowledge. Return exactly one JSON object.",
    },
    {
      role: "user",
      content: JSON.stringify({
        instructions:
          "Judge whether the claim title, signed integer year, and place are correct. verdict must be one of TRUE,FALSE,WRONG_YEAR,WRONG_PLACE,MISNAMED,NOT_REAL,GENERIC,UNVERIFIABLE,AMBIGUOUS. Cite exact quotes of at most 25 words copied from pack source text; use source_id values exactly. corrected must be null or an object containing only corrected year,title,place. Output keys: verdict,title_ok,year_ok,place_ok,evidence,corrected.",
        claim: claimForPrompt(claim),
        evidence_pack: pack,
      }),
    },
  ];
}

function judgePrompt(claim: VerifyClaim, proven: ProvenQuote[]): { role: "system" | "user"; content: string }[] {
  const evidence = proven
    .filter((row) => !row.discarded && row.proof.found)
    .map((row) => ({
      source_id: row.source_id,
      family: row.family,
      quote: row.quote,
      surrounding_text: row.context,
      mechanical_proof: row.proof,
    }));
  return [
    {
      role: "system",
      content:
        "You are independent judge B in a strict fact verifier. You see only mechanically proven quote evidence. Return exactly one JSON object; use verdict INSUFFICIENT when the evidence cannot decide.",
    },
    {
      role: "user",
      content: JSON.stringify({
        instructions:
          "Judge the claim using only this evidence. verdict must be TRUE,FALSE,WRONG_YEAR,WRONG_PLACE,MISNAMED,NOT_REAL,GENERIC,UNVERIFIABLE,AMBIGUOUS,INSUFFICIENT. Output keys: verdict,title_ok,year_ok,place_ok,reason,corrected.",
        claim: claimForPrompt(claim),
        proven_evidence: evidence,
      }),
    },
  ];
}

function tieBreakPrompt(
  claim: VerifyClaim,
  proven: ProvenQuote[],
  a: VerifyModelAssessment | null,
  b: VerifyModelAssessment | null,
): { role: "system" | "user"; content: string }[] {
  const evidence = proven
    .filter((row) => !row.discarded && row.proof.found)
    .map((row) => ({ source_id: row.source_id, family: row.family, quote: row.quote, surrounding_text: row.context, mechanical_proof: row.proof }));
  return [
    {
      role: "system",
      content: "You are tie-break C in a strict fact verifier. Use only the supplied proven evidence. Return exactly one JSON object.",
    },
    {
      role: "user",
      content: JSON.stringify({
        instructions:
          "Resolve the disagreement conservatively. Absence of evidence is not proof that an event is unreal. verdict must be TRUE,FALSE,WRONG_YEAR,WRONG_PLACE,MISNAMED,NOT_REAL,GENERIC,UNVERIFIABLE,AMBIGUOUS. Output keys: verdict,title_ok,year_ok,place_ok,reason,corrected.",
        claim: claimForPrompt(claim),
        proven_evidence: evidence,
        reader_a: a ? { verdict: a.verdict, title_ok: a.title_ok, year_ok: a.year_ok, place_ok: a.place_ok } : null,
        judge_b: b ? { verdict: b.verdict, title_ok: b.title_ok, year_ok: b.year_ok, place_ok: b.place_ok } : null,
      }),
    },
  ];
}

export async function selectLiveVerifyModels(apiKey: string): Promise<VerifyModels> {
  const picked = await pickVerifyModels({ apiKey });
  if (!picked) throw new Error("fewer_than_2_free_model_families");
  return picked;
}

export async function verifyClaim(input: {
  claim: VerifyClaim;
  apiKey: string;
  models: VerifyModels;
  breakers: ModelCircuitBreakers;
}): Promise<VerifyExecution> {
  const { claim } = input;
  const retrieval = await retrieveEvidence(claim);
  const invocations: ModelInvocation[] = [];
  let calls = 0;
  let cost = 0;

  const aCall = await callModelRole({
    apiKey: input.apiKey,
    model: input.models.a,
    role: "A",
    messages: readerPrompt(claim, retrieval),
    breakers: input.breakers,
  });
  invocations.push(aCall.invocation);
  calls += aCall.calls;
  cost += aCall.invocation.cost_usd;
  if (aCall.halt_reason) throw new VerifyHaltError(aCall.halt_reason);
  if (aCall.defer) throw new VerifyDeferError();
  const a = aCall.assessment;
  const citations = a && "evidence" in a && Array.isArray(a.evidence) ? a.evidence : [];
  const proven = proveQuotes({ claim, sources: retrieval.sources, citations });
  const surviving = proven.filter((row) => !row.discarded && row.proof.found);

  const bCall = await callModelRole({
    apiKey: input.apiKey,
    model: input.models.b,
    role: "B",
    messages: judgePrompt(claim, surviving),
    breakers: input.breakers,
  });
  invocations.push(bCall.invocation);
  calls += bCall.calls;
  cost += bCall.invocation.cost_usd;
  if (bCall.halt_reason) throw new VerifyHaltError(bCall.halt_reason);
  if (bCall.defer) throw new VerifyDeferError();
  const b = bCall.assessment;

  let c: VerifyModelAssessment | null = null;
  if (input.models.c && shouldRunTieBreak(a, b, surviving)) {
    const cCall = await callModelRole({
      apiKey: input.apiKey,
      model: input.models.c,
      role: "C",
      messages: tieBreakPrompt(claim, surviving, a, b),
      breakers: input.breakers,
    });
    invocations.push(cCall.invocation);
    calls += cCall.calls;
    cost += cCall.invocation.cost_usd;
    if (cCall.halt_reason) throw new VerifyHaltError(cCall.halt_reason);
    if (cCall.defer) throw new VerifyDeferError();
    c = cCall.assessment;
  }

  const consensus = decideConsensus({ a, b, c, proven: surviving, genericScene: a?.verdict === "GENERIC" });
  if (cost !== 0) throw new VerifyHaltError("nonzero_cost");
  const sources = surviving.map((row) => ({
    url: row.url,
    domain: row.domain,
    family: row.family,
    quote: row.quote,
    proof: row.proof,
  }));
  const result: VerifyResult = {
    ref: claim.ref,
    verdict: consensus.verdict,
    title_ok: consensus.title_ok,
    year_ok: consensus.year_ok,
    place_ok: consensus.place_ok,
    reliability: consensus.reliability,
    needs_recheck: consensus.needs_recheck,
    n_sources: consensus.n_sources,
    independent_families: consensus.independent_families,
    sources,
    corrected: consensus.corrected,
    models: invocations,
    cost_usd: 0,
    calls,
  };
  return {
    result,
    retrieval,
    proven: surviving,
    consensus,
    assessments: { a, b, c },
    invocations,
    adapterStatuses: retrieval.adapters,
    halt_reason: null,
  };
}

export async function runClaimsMode(input: {
  claims: VerifyClaim[];
  apiKey: string;
  maxCalls?: number;
}): Promise<{ results: VerifyResult[]; executions: VerifyExecution[]; models: VerifyModels; preflight_calls: number }> {
  const models = await selectLiveVerifyModels(input.apiKey);
  const breakers = new ModelCircuitBreakers();
  const results: VerifyResult[] = [];
  const executions: VerifyExecution[] = [];
  let usedCalls = models.evidence.length;
  const cap = input.maxCalls ?? 60;
  for (const claim of input.claims) {
    if (usedCalls >= cap) throw new Error("run_call_cap");
    const execution = await verifyClaim({ claim, apiKey: input.apiKey, models, breakers });
    executions.push(execution);
    results.push(execution.result);
    usedCalls += execution.result.calls;
  }
  return { results, executions, models, preflight_calls: models.evidence.length };
}

export type VerifySettings = Record<string, string>;

export async function readVerifySettings(pool: Pool): Promise<VerifySettings> {
  const result = await pool.query<{ key: string; value: string }>("select key,value from public.verify_settings");
  return Object.fromEntries(result.rows.map((row) => [row.key, row.value]));
}

async function storeChosenModels(pool: Pool, models: VerifyModels): Promise<void> {
  const rows: Array<[string, string]> = [
    ["verify_model_a", models.a.id],
    ["verify_model_b", models.b.id],
    ["verify_model_c", models.c?.id ?? ""],
  ];
  for (const [key, value] of rows) {
    await pool.query("insert into public.verify_settings(key,value,updated_at) values ($1,$2,now()) on conflict (key) do update set value=excluded.value, updated_at=now()", [key, value]);
  }
}

async function dailyCallsMade(pool: Pool): Promise<number> {
  const result = await pool.query<{ calls: string | number }>(
    "select coalesce(sum(calls_made),0)::int as calls from public.verify_runs where started_at >= ((now() at time zone 'utc')::date AT TIME ZONE 'utc')",
  );
  return Number(result.rows[0]?.calls ?? 0);
}

export async function fetchOpenRouterCredits(apiKey: string): Promise<number | null> {
  try {
    const response = await fetch("https://openrouter.ai/api/v1/credits", {
      headers: { Authorization: `Bearer ${apiKey}`, "X-Title": "GH-verify" },
    });
    if (!response.ok) return null;
    const body = await response.json().catch(() => null);
    const value = body && typeof body === "object" ? (body as { data?: { total_credits?: unknown } }).data?.total_credits : null;
    return typeof value === "number" ? value : null;
  } catch {
    return null;
  }
}

type EventCandidateRow = VerifySelectionCandidate & {
  title: string;
  description: string | null;
  display_name: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
};

function claimFromEvent(row: EventCandidateRow): VerifyClaim {
  const placeParts = [...new Set([row.display_name, row.country].filter((value): value is string => typeof value === "string" && value.trim() !== ""))];
  return {
    ref: `event:${row.event_id}`,
    title: row.title,
    year: row.event_year,
    place: placeParts.length > 0 ? placeParts.join(", ") : null,
    lat: row.latitude,
    lon: row.longitude,
    description: row.description,
  };
}

async function insertVerdictRow(pool: Pool, input: {
  runId: string;
  itemRef: string;
  eventId?: string | null;
  role: string;
  model?: string | null;
  verdict?: string | null;
  assessment?: VerifyModelAssessment | null;
  consensus?: VerifyConsensusResult | null;
  sources?: unknown;
  proof?: unknown;
  cost?: number;
  latency?: number | null;
  errorClass?: string | null;
}): Promise<void> {
  await pool.query(
    `insert into public.verify_verdicts
      (run_id,item_ref,event_id,role,model,verdict,title_ok,year_ok,place_ok,sources,proof,cost_usd,latency_ms,error_class)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14)`,
    [
      input.runId,
      input.itemRef,
      input.eventId ?? null,
      input.role,
      input.model ?? null,
      input.verdict ?? null,
      input.consensus ? input.consensus.title_ok : input.assessment?.title_ok ?? null,
      input.consensus ? input.consensus.year_ok : input.assessment?.year_ok ?? null,
      input.consensus ? input.consensus.place_ok : input.assessment?.place_ok ?? null,
      JSON.stringify(input.sources ?? []),
      input.proof == null ? null : JSON.stringify(input.proof),
      input.cost ?? 0,
      input.latency ?? null,
      input.errorClass ?? null,
    ],
  );
}

async function releaseClaims(pool: Pool, eventIds: string[]): Promise<void> {
  if (eventIds.length === 0) return;
  await pool.query(
    "update public.event_review_queue set claimed_by=null, claimed_at=null, lease_until=null where event_id = any($1::uuid[])",
    [eventIds],
  );
}

async function writeFactCheckIfGated(pool: Pool, input: {
  enabled: boolean;
  eventId: string;
  runId: string;
  execution: VerifyExecution;
  checker: string;
}): Promise<void> {
  if (!input.enabled) return;
  const result = input.execution.result;
  await pool.query(
    `insert into public.event_fact_checks
      (event_id,run_id,protocol,verdict,title_ok,year_ok,place_ok,n_sources,sources,corrected,needs_recheck,reliability,checker)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13)`,
    [
      input.eventId,
      input.runId,
      VERIFY_PROTOCOL,
      result.verdict,
      result.title_ok,
      result.year_ok,
      result.place_ok,
      result.n_sources,
      JSON.stringify(result.sources),
      result.corrected == null ? null : JSON.stringify(result.corrected),
      result.needs_recheck,
      result.reliability,
      input.checker,
    ],
  );
}

export async function runEventsMode(input: {
  apiKey: string;
  pool: Pool;
  write: boolean;
  trigger?: string;
}): Promise<Record<string, unknown>> {
  const settings = await readVerifySettings(input.pool);
  if (settings.verify_enabled !== "true") {
    return { disabled: true, message: "disabled" };
  }

  const models = await selectLiveVerifyModels(input.apiKey);
  await storeChosenModels(input.pool, models);
  const credits = await fetchOpenRouterCredits(input.apiKey);
  const runCapCalls = Number(settings.verify_run_cap_calls ?? 60);
  const configuredDailyCap = Number(settings.verify_daily_cap_calls ?? 300);
  const dailyCapCalls = effectiveDailyCapCalls(configuredDailyCap, credits);
  const maxItems = Number(settings.verify_max_items_per_run ?? 20);
  const alreadyDailyCalls = await dailyCallsMade(input.pool);
  let runCalls = models.evidence.length;
  let cost = 0;
  let halted = false;
  let haltReason: string | null = null;

  const runInsert = await input.pool.query<{ id: string }>(
    `insert into public.verify_runs(trigger,mode,items_attempted,items_ok,items_deferred,calls_made,cost_usd,config)
     values ($1,$2,0,0,0,0,0,$3::jsonb) returning id`,
    [
      input.trigger ?? "manual",
      input.write ? "write" : "dry",
      JSON.stringify({
        models: { a: models.a.id, b: models.b.id, c: models.c?.id ?? null },
        preflight_calls: models.evidence.length,
        credits_tier_clamped: credits !== null && credits < 10,
        run_cap_calls: runCapCalls,
        daily_cap_calls: dailyCapCalls,
      }),
    ],
  );
  const runId = runInsert.rows[0].id;

  const candidatesResult = await input.pool.query<EventCandidateRow & { checked_at?: Date | null; protocol?: string | null }>(
    `select e.id as event_id, e.title, e.description, e.event_year,
            l.display_name, l.country, l.continent, l.latitude, l.longitude,
            count(fc.id)::int as fact_check_count,
            er.checked_at, er.protocol
       from public.events e
       join public.locations l on l.event_id = e.id
       join public.event_review_queue q on q.event_id = e.id
       left join public.event_fact_checks fc on fc.event_id = e.id
       left join public.event_reliability er on er.event_id = e.id
      where e.status = 'validated'
        and e.retired_at is null
        and q.done_at is null
        and (er.verdict is null or er.needs_recheck is true or er.verdict not in ('FALSE','WRONG_YEAR','WRONG_PLACE','MISNAMED','NOT_REAL'))
        and (er.checked_at is null or er.protocol is distinct from $1 or er.checked_at < now() - interval '30 days')
      group by e.id, e.title, e.description, e.event_year, l.display_name, l.country, l.continent, l.latitude, l.longitude, er.checked_at, er.protocol`,
    [VERIFY_PROTOCOL],
  );
  const selected = selectCellRoundRobin(candidatesResult.rows, maxItems);
  const checker = `verify:${models.a.id}+${models.b.id}+${models.c?.id ?? "none"}`;
  const breakers = new ModelCircuitBreakers();
  const summary: Array<Record<string, unknown>> = [];
  let attempted = 0;
  let ok = 0;
  let deferred = 0;
  let claimedIds: string[] = [];

  try {
    const selectedIds = selected.map((row) => row.event_id);
    if (selectedIds.length > 0) {
      const claimRows = await input.pool.query<{ event_id: string }>(
        `update public.event_review_queue
            set claimed_by=$1, claimed_at=now(), lease_until=now()+interval '30 minutes'
          where event_id = any($2::uuid[])
            and done_at is null
            and (claimed_by is null or lease_until < now())
          returning event_id`,
        [`verifier:${runId}`, selectedIds],
      );
      claimedIds = claimRows.rows.map((row) => row.event_id);
    }

    for (const row of selected) {
      if (!claimedIds.includes(row.event_id)) {
        deferred += 1;
        continue;
      }
      try {
        assertWithinCallCaps({ runCalls, dailyCalls: alreadyDailyCalls + runCalls, runCapCalls, dailyCapCalls });
      } catch {
        deferred += 1;
        continue;
      }
      attempted += 1;
      const claim = claimFromEvent(row);
      try {
        const execution = await verifyClaim({ claim, apiKey: input.apiKey, models, breakers });
        runCalls += execution.result.calls;
        cost += execution.result.cost_usd;
        await insertVerdictRow(input.pool, {
          runId,
          itemRef: claim.ref,
          eventId: row.event_id,
          role: "RETRIEVAL",
          sources: execution.adapterStatuses,
        });
        const roles = [
          ["A", execution.assessments.a, execution.invocations.find((row2) => row2.role === "A")],
          ["B", execution.assessments.b, execution.invocations.find((row2) => row2.role === "B")],
          ["C", execution.assessments.c, execution.invocations.find((row2) => row2.role === "C")],
        ] as const;
        for (const [role, assessment, invocation] of roles) {
          if (!invocation) continue;
          await insertVerdictRow(input.pool, {
            runId,
            itemRef: claim.ref,
            eventId: row.event_id,
            role,
            model: invocation.model,
            verdict: invocation.verdict || null,
            assessment,
            sources: assessment && "evidence" in assessment ? assessment.evidence : [],
            cost: invocation.cost_usd,
            latency: invocation.latency_ms,
            errorClass: invocation.error_class,
          });
        }
        await insertVerdictRow(input.pool, {
          runId,
          itemRef: claim.ref,
          eventId: row.event_id,
          role: "CONSENSUS",
          verdict: execution.result.verdict,
          consensus: execution.consensus,
          sources: execution.result.sources,
          proof: {
            reason: execution.consensus.reason,
            n_sources: execution.result.n_sources,
            independent_families: execution.result.independent_families,
          },
          cost: 0,
        });
        const writeEnabled = settings.verify_write_fact_checks === "true" && input.write;
        await writeFactCheckIfGated(input.pool, { enabled: writeEnabled, eventId: row.event_id, runId, execution, checker });
        ok += 1;
        summary.push({
          ref: claim.ref,
          title: claim.title,
          year: claim.year,
          retrieval: execution.adapterStatuses,
          models: execution.result.models,
          consensus: execution.result.verdict,
          reason: execution.consensus.reason,
          sources: execution.result.sources,
          latency_ms: execution.result.models.reduce((sum, row2) => sum + row2.latency_ms, 0),
          calls: execution.result.calls,
        });
      } catch (error) {
        if (error instanceof VerifyHaltError) {
          halted = true;
          haltReason = error.haltReason;
          break;
        }
        if (error instanceof VerifyDeferError) {
          deferred += 1;
          summary.push({ ref: claim.ref, deferred: true, error: "defer_429" });
          continue;
        }
        deferred += 1;
        summary.push({ ref: claim.ref, error: "item_error" });
      }
    }
  } finally {
    await releaseClaims(input.pool, claimedIds);
    await input.pool.query(
      `update public.verify_runs
          set finished_at=now(), items_attempted=$2, items_ok=$3, items_deferred=$4,
              calls_made=$5, cost_usd=$6, halted=$7, halt_reason=$8
        where id=$1`,
      [runId, attempted, ok, deferred, runCalls, cost, halted, haltReason],
    );
  }

  return {
    disabled: false,
    run_id: runId,
    models: { a: models.a.id, b: models.b.id, c: models.c?.id ?? null },
    preflight: models.evidence,
    credits,
    daily_cap_clamped_to_25: credits !== null && credits < 10,
    attempted,
    ok,
    deferred,
    calls: runCalls,
    cost_usd: cost,
    halted,
    halt_reason: haltReason,
    items: summary,
  };
}

export async function runProbeMode(input: { apiKey: string }): Promise<Record<string, unknown>> {
  const claims: VerifyClaim[] = [
    { ref: "probe:hastings", title: "Battle of Hastings", year: 1066, place: "Hastings, England", lat: null, lon: null, description: null },
    { ref: "probe:isandlwana", title: "Battle of Isandlwana", year: 1879, place: "Isandlwana, South Africa", lat: null, lon: null, description: null },
    { ref: "probe:meiji", title: "Meiji Restoration", year: 1868, place: "Japan", lat: null, lon: null, description: null },
  ];
  const adapterRows: AdapterRunStatus[] = [];
  const seen = new Map<string, AdapterRunStatus>();
  for (const claim of claims) {
    const bundle = await retrieveEvidence(claim);
    for (const row of bundle.adapters) {
      const existing = seen.get(row.adapter);
      if (!existing) seen.set(row.adapter, { ...row });
      else {
        existing.ok = existing.ok && row.ok;
        existing.latency_ms += row.latency_ms;
        existing.hit_count += row.hit_count;
        existing.domains = [...new Set([...existing.domains, ...row.domains])];
        if (!row.ok) existing.error = row.error;
      }
    }
  }
  adapterRows.push(...seen.values());
  const models = await selectLiveVerifyModels(input.apiKey);
  const modelRows = [
    { role: "A", model: models.a.id, family: models.a.id.split("/")[0], ok: true, status: 200 },
    { role: "B", model: models.b.id, family: models.b.id.split("/")[0], ok: true, status: 200 },
    ...(models.c ? [{ role: "C", model: models.c.id, family: models.c.id.split("/")[0], ok: true, status: 200 }] : []),
  ];
  return { adapters: adapterRows, models: modelRows, preflight: models.evidence, candidate_count: models.candidate_count };
}
