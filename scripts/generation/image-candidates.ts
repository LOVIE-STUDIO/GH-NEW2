// EDQ-BUILD-NEWEVENTPIPE-1210-973 — S4 candidate image generation/storage.
// Live spend requires explicit --write. Dry-run is the default.
import { createHash } from "node:crypto";
import { getDbPool } from "@/server/db";
import { DEFAULT_IMAGE_GEN_MODEL_ID, getImageGenModel } from "@/core/imageGen/registry";
import { generateImageRunware, isRunwareAbortStatus } from "@/core/imageGen/runware";
import { storeGeneratedEventImage } from "@/core/imageGen/store";
import { flagIds, flagNumber, log, logError, parseFlags, selectCandidates, writeCandidateState } from "./pipelineCommon";

function promptHash(s: string): string { return createHash("sha256").update(s).digest("hex").slice(0, 16); }

async function main() {
  const flags = parseFlags();
  const limit = Math.min(25, flagNumber(flags, "limit", 10));
  const write = flags.has("write");
  const maxCost = flagNumber(flags, "max-cost-usd", 0.8);
  const apiKey = process.env.RUNWARE_API_KEY;
  if (write && !apiKey) throw new Error("missing_env_RUNWARE_API_KEY");
  const entry = getImageGenModel(DEFAULT_IMAGE_GEN_MODEL_ID);
  if (!entry?.enabled || !entry.airId) throw new Error("default_image_model_unavailable");
  const pool = getDbPool();
  const rows = await selectCandidates(pool, "checked", limit, flagIds(flags, "candidate-ids"));
  log(`[image] candidates=${rows.length} model=${entry.id} air=${entry.airId} size=${entry.defaultSize.width}x${entry.defaultSize.height} mode=${write ? "WRITE" : "DRY-RUN"}`);
  let completed = 0, failed = 0, plannedCost = 0;
  for (const row of rows) {
    const variants: any[] = [];
    let rowCost = 0;
    for (const variant of [1, 2]) {
      const prompt = `${row.ai_prompt ?? ""}\nVariant ${variant}: distinct documentary camera angle and composition, same evidence-only subject.`;
      const hash = promptHash(prompt);
      const taskId = `candidate:${row.id}:v${variant}:${hash}`;
      const existing = await pool.query(`SELECT id,status,storage_path,public_url,content_type,cost_usd FROM image_generation_log WHERE task_id=$1 ORDER BY created_at DESC LIMIT 1`, [taskId]);
      if (existing.rows[0]?.status === "completed") {
        variants.push({ variant, ...existing.rows[0], idempotent: true });
        continue;
      }
      if (!write) {
        variants.push({ variant, task_id: taskId, planned: true });
        plannedCost += entry.price_usd_est ?? 0;
        continue;
      }
      if (plannedCost + rowCost + (entry.price_usd_est ?? 0) > maxCost) throw new Error(`image_spend_cap_reached_${maxCost}`);
      const started = Date.now();
      const ins = await pool.query(
        `INSERT INTO image_generation_log (candidate_id,event_id,model_id,air_id,positive_prompt,negative_prompt,width,height,task_id,status,generation_ms,cost_usd,error)
         VALUES ($1,NULL,$2,$3,$4,$5,$6,$7,$8,'pending',NULL,NULL,NULL) RETURNING id`,
        [row.id, entry.id, entry.airId, prompt, row.negative_prompt ?? "", entry.defaultSize.width, entry.defaultSize.height, taskId]);
      const logId = ins.rows[0].id as string;
      try {
        const generated = await generateImageRunware({ apiKey: apiKey!, model: entry.airId, prompt, negativePrompt: row.negative_prompt ?? "", width: entry.defaultSize.width, height: entry.defaultSize.height });
        const stored = await storeGeneratedEventImage({ scopeId: row.id, imageId: logId, providerUrl: generated.imageUrl });
        const cost = generated.cost ?? entry.price_usd_est ?? 0;
        rowCost += cost; plannedCost += cost;
        await pool.query(
          `UPDATE image_generation_log SET status='completed',storage_path=$2,public_url=$3,content_type=$4,byte_length=$5,generation_ms=$6,cost_usd=$7,updated_at=now() WHERE id=$1`,
          [logId, stored.storagePath, stored.publicUrl, stored.contentType, stored.byteLength, Date.now() - started, cost]);
        variants.push({ variant, id: logId, storage_path: stored.storagePath, public_url: stored.publicUrl, content_type: stored.contentType, cost_usd: cost, image_url: stored.publicUrl });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await pool.query(`UPDATE image_generation_log SET status='failed',generation_ms=$2,error=$3,updated_at=now() WHERE id=$1`, [logId, Date.now() - started, message.slice(0, 500)]);
        if ((err as any)?.status && isRunwareAbortStatus((err as any).status)) throw err;
        failed += 1;
      }
    }
    const done = variants.filter((v) => v.public_url || v.status === "completed");
    if (done.length >= 2) completed += 1;
    if (write) await writeCandidateState(pool, row, { checksPatch: { image_generation: { pass: done.length >= 2, variants, cost_usd: rowCost, model: entry.id, updated_at: new Date().toISOString() } } });
    log(`[image] ${row.wikidata_qid} completed_variants=${done.length} cost=${rowCost}`);
  }
  log(`[image] done completed_candidates=${completed} failed_items=${failed} spend=${plannedCost}`);
  await pool.end();
}
main().catch((e) => { logError(`[image] fatal ${e instanceof Error ? e.message : e}`); process.exit(1); });
