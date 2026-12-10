// EDQ-BUILD-NEWEVENTPIPE-1210-973 — S3 three-judge entailment panel.
// Dry-run by default; --write updates generation_candidates. 12 negative controls gate the run.
import { getDbPool } from "@/server/db";
import { buildEvidenceCorpus, type CandidateHint } from "@/core/narrationGrounding";
import { buildNegativeControls, claimsFromNarration, extractPanelJson, falseCertifications, validatePanelVerdicts, verdictRowsFromJson, type PanelClaim } from "@/core/panelJudge";
import { callStructuredOpenRouter, evidencePack, flagIds, flagNumber, log, logError, parseFlags, safeJsonArray, selectCandidates, writeCandidateState } from "./pipelineCommon";

function judgePrompt(claims: PanelClaim[], evidenceJson: string) {
  return [
    { role: "system" as const, content: "You are a strict evidence entailment judge. Use only the evidence pack. Return JSON only." },
    { role: "user" as const, content: `Evidence pack JSON:\n${evidenceJson}\n\nClaims:\n${JSON.stringify(claims)}\n\nReturn {"verdicts":[{"claim_id":"...","supported":boolean,"quote":"verbatim evidence quote"}]}. For supported=true, quote must be a verbatim contiguous evidence passage of at least four words. If uncertain or evidence absent, supported=false and quote="".` },
  ];
}

async function judgeOnce(apiKey: string, model: string, claims: PanelClaim[], pack: any) {
  const response = await callStructuredOpenRouter({
    apiKey,
    model,
    messages: judgePrompt(claims, JSON.stringify(pack)),
    schemaName: "submit_panel_verdicts",
    schema: {
      type: "object",
      properties: {
        verdicts: { type: "array", items: { type: "object", properties: { claim_id: { type: "string" }, supported: { type: "boolean" }, quote: { type: "string" } }, required: ["claim_id", "supported", "quote"] } },
      },
      required: ["verdicts"],
    },
    maxTokens: 3000,
  });
  if (!response.ok) return { error: response.error ?? "llm_error", rows: [], cost: response.costUsd, calls: 1 };
  return { rows: verdictRowsFromJson(extractPanelJson(response.text)), cost: response.costUsd, calls: 1 };
}

async function main() {
  const flags = parseFlags();
  const limit = Math.min(25, flagNumber(flags, "limit", 10));
  const write = flags.has("write");
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("missing_env_OPENROUTER_API_KEY");
  const pool = getDbPool();
  const rows = await selectCandidates(pool, "narrated", limit, flagIds(flags, "candidate-ids"));
  if (!rows.length) { log("[panel] no narrated candidates"); await pool.end(); return; }
  const defaultIds = ["nvidia/nemotron-3.5-lightning:free", "recursive/flint-v1.1:free", "liquid/lfm-3-1.7b:free"];
  const rawIds = flags.get("models");
  const judges = typeof rawIds === "string" ? rawIds.split(",").map((s) => s.trim()).filter(Boolean) : defaultIds;
  if (judges.length !== 3 || new Set(judges.map((id) => id.split("/")[0])).size !== 3) throw new Error("panel_requires_3_model_families");
  log(`[panel] candidates=${rows.length} judges=${judges.join(",")} mode=${write ? "WRITE" : "DRY-RUN"}`);

  // Twelve negative controls once per run, using the first candidate's evidence.
  const controlHost = rows[0];
  const controlPack = evidencePack(controlHost);
  const controls = buildNegativeControls({ title: controlPack.title, year: controlPack.year, locationName: controlPack.locationName, country: controlPack.country, continent: controlPack.continent });
  const controlClaims = controls.map((c) => ({ id: c.id, text: c.claim, kind: "control" as const }));
  const controlSummary: Array<{ model: string; false_certifications: string[] }> = [];
  for (const model of judges) {
    const result = await judgeOnce(apiKey, model, controlClaims, controlPack);
    const falseIds = falseCertifications(result.rows, controls);
    controlSummary.push({ model: model, false_certifications: falseIds });
  }
  const falseTotal = controlSummary.reduce((n, r) => n + r.false_certifications.length, 0);
  log(`[panel] negative_controls false_certifications=${falseTotal}/36`);
  if (falseTotal > 0) {
    logError(`[panel] RUN VOID false certification — no promotion ${JSON.stringify(controlSummary)}`);
    await pool.end();
    process.exit(2);
  }

  let checked = 0, rejected = 0;
  for (const row of rows) {
    const pack = evidencePack(row);
    const normalizedEvidence = buildEvidenceCorpus(pack);
    const hints = safeJsonArray<CandidateHint>(row.hints);
    const claims = claimsFromNarration(row.description ?? "", hints);
    const judgeResults: any[] = [];
    let pass = true, cost = 0, calls = 0;
    for (const model of judges) {
      const result = await judgeOnce(apiKey, model, claims, pack);
      calls += result.calls; cost += result.cost;
      if (result.error) {
        pass = false;
        judgeResults.push({ model: model, error: result.error });
        continue;
      }
      const validation = validatePanelVerdicts({ claims, rows: result.rows, normalizedEvidence });
      if (!validation.pass) pass = false;
      judgeResults.push({ model: model, pass: validation.pass, unsupported: validation.unsupported, invalid_quotes: validation.invalidQuotes, missing: validation.missingClaimIds, rows: validation.rows });
    }
    if (pass) checked += 1; else rejected += 1;
    log(`[panel] ${pass ? "ok" : "reject"} ${row.wikidata_qid} cost=${cost}`);
    if (write) await writeCandidateState(pool, row, {
      status: pass ? "checked" : "rejected",
      checksPatch: { panel: { pass, judges: judgeResults, negative_controls: { count: controls.length, false_certifications: falseTotal, models: controlSummary }, calls, cost_usd: cost } },
    });
  }
  log(`[panel] done checked=${checked} rejected=${rejected}`);
  await pool.end();
}
main().catch((e) => { logError(`[panel] fatal ${e instanceof Error ? e.message : e}`); process.exit(1); });
