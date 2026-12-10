// EDQ-BUILD-NEWEVENTPIPE-1210-973 — S5 candidate image chrono gate.
// Uses free/cheap vision catalog rows; dry-run performs no model calls.
import { getDbPool } from "@/server/db";
import { buildChronoAuditMessages, parseChronoAudit, type ChronoFinding } from "@/core/imageChrono";
import { decideChronoGate, chronoNegativeAppend } from "@/core/chronoGate";
import { DEFAULT_IMAGE_GEN_MODEL_ID, getImageGenModel } from "@/core/imageGen/registry";
import { generateImageRunware } from "@/core/imageGen/runware";
import { storeGeneratedEventImage } from "@/core/imageGen/store";
import { evidencePack, flagIds, flagNumber, log, logError, parseFlags, selectCandidates, writeCandidateState } from "./pipelineCommon";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
async function visionAudit(apiKey: string, modelId: string, input: { imageUrl: string; year: number | null; locationName: string | null; title: string | null; description: string | null }) {
  const response = await fetch(OPENROUTER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}`, "HTTP-Referer": "https://digthepast.org", "X-Title": "Guess-History Candidate Chrono" },
    body: JSON.stringify({ model: modelId, messages: buildChronoAuditMessages(input), temperature: 0.2, max_tokens: 2048 }),
    signal: AbortSignal.timeout(45000),
  });
  if (response.status === 401 || response.status === 402 || response.status === 403) throw new Error(`openrouter_http_${response.status}`);
  if (!response.ok) return { findings: [] as ChronoFinding[], costUsd: 0, error: `openrouter_http_${response.status}` };
  const json = await response.json() as any;
  const text = json?.choices?.[0]?.message?.content;
  const parsed = parseChronoAudit(typeof text === "string" ? text : "");
  return { findings: parsed.findings, costUsd: typeof json?.usage?.cost === "number" ? json.usage.cost : 0, error: parsed.error ?? null };
}

async function main() {
  const flags = parseFlags();
  const limit = Math.min(25, flagNumber(flags, "limit", 10));
  const write = flags.has("write");
  const maxCost = flagNumber(flags, "max-cost-usd", 0.2);
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (write && !apiKey) throw new Error("missing_env_OPENROUTER_API_KEY");
  const pool = getDbPool();
  const rows = await selectCandidates(pool, "checked", limit, flagIds(flags, "candidate-ids"));
  const visionRows = await pool.query(`SELECT model_id,is_free,price_prompt_usd,price_completion_usd FROM openrouter_models WHERE is_vision=true AND availability_status='available' ORDER BY is_free DESC, price_prompt_usd ASC NULLS LAST LIMIT 30`);
  const byProvider = new Map<string,string>();
  for (const row of visionRows.rows) {
    const provider = String(row.model_id).split("/")[0];
    if (!byProvider.has(provider)) byProvider.set(provider, row.model_id);
    if (byProvider.size >= 2) break;
  }
  const models = [...byProvider.values()].slice(0,2);
  log(`[chrono] candidates=${rows.length} vision_models=${models.join(",") || "none"} mode=${write ? "WRITE" : "DRY-RUN"}`);
  if (!write) { log("[chrono] dry-run plan only"); await pool.end(); return; }
  if (models.length < 2) throw new Error("chrono_requires_2_independent_vision_models");
  let clean = 0, held = 0, spend = 0;
  const entry = getImageGenModel(DEFAULT_IMAGE_GEN_MODEL_ID);
  for (const row of rows) {
    const variants = Array.isArray(row.checks?.image_generation?.variants) ? [...row.checks.image_generation.variants] : [];
    const pack = evidencePack(row);
    if (variants.length < 2) { log(`[chrono] ${row.wikidata_qid} missing_variants`); continue; }
    let regenerations = 0;
    let finalDecision = null as ReturnType<typeof decideChronoGate> | null;
    let auditRows: any[] = [];
    while (true) {
      auditRows = [];
      for (const variant of variants.slice(0,2)) {
        const audits = [];
        for (const modelId of models) {
          const result = await visionAudit(apiKey!, modelId, { imageUrl: variant.public_url ?? variant.image_url, year: row.event_year, locationName: pack.locationName ?? null, title: pack.title, description: row.description });
          spend += result.costUsd;
          audits.push({ modelId, findings: result.findings, costUsd: result.costUsd, error: result.error });
        }
        auditRows.push({ variant: variant.variant, audits });
      }
      const all = auditRows.flatMap((v) => v.audits);
      finalDecision = decideChronoGate(all);
      if (!finalDecision.held || regenerations >= 2 || spend > maxCost) break;
      regenerations += 1;
      const negative = chronoNegativeAppend(row.negative_prompt ?? "", finalDecision.heldCategories);
      if (!entry?.airId || !process.env.RUNWARE_API_KEY) break;
      for (let vi = 0; vi < Math.min(2, variants.length); vi++) {
        const variant = variants[vi];
        const prompt = `${row.ai_prompt ?? ""}\nRegenerated variant ${variant.variant}: avoid every anachronistic ${finalDecision.heldCategories.join(" and ")} element.`;
        const generated = await generateImageRunware({ apiKey: process.env.RUNWARE_API_KEY, model: entry.airId, prompt, negativePrompt: negative, width: entry.defaultSize.width, height: entry.defaultSize.height });
        const logId = variant.id ?? `regen-${Date.now()}-${vi}`;
        const stored = await storeGeneratedEventImage({ scopeId: row.id, imageId: `${logId}-r${regenerations}`, providerUrl: generated.imageUrl });
        const cost = generated.cost ?? entry.price_usd_est ?? 0;
        spend += cost;
        variants[vi] = { ...variant, negative_prompt: negative, public_url: stored.publicUrl, image_url: stored.publicUrl, storage_path: stored.storagePath, regeneration: regenerations, regen_cost_usd: cost };
      }
    }
    const parked = finalDecision?.held === true;
    if (parked) held += 1; else if (finalDecision?.clean) clean += 1;
    await writeCandidateState(pool, row, { checksPatch: {
      image_status: parked ? "held" : "clean",
      chrono: { pass: finalDecision?.clean === true, held: parked, held_categories: finalDecision?.heldCategories ?? [], independent_models: finalDecision?.independentModelCount ?? 0, audits: auditRows, regenerations, spend_usd: spend, updated_at: new Date().toISOString() },
      image_generation: { ...(row.checks?.image_generation ?? {}), variants },
    }});
    log(`[chrono] ${row.wikidata_qid} ${parked ? "held" : finalDecision?.clean ? "clean" : "inconclusive"} regen=${regenerations}`);
  }
  log(`[chrono] done clean=${clean} held=${held} spend=${spend}`);
  await pool.end();
}
main().catch((e) => { logError(`[chrono] fatal ${e instanceof Error ? e.message : e}`); process.exit(1); });
