// EDQ-BUILD-NEWEVENTPIPE-1210-973 — S6 blind verification + publish gate.
// DRY-RUN is default. --commit is the only mode that inserts events/images/hints/fact-check rows.
import { getDbPool } from "@/server/db";
import { evaluatePublishGate, eventSlugFor, type BlindVerificationSummary } from "@/core/publishGate";
import { factsLocked, evidencePack, flagIds, flagNumber, log, logError, parseFlags, safeJsonArray, selectCandidates, writeCandidateState } from "./pipelineCommon";
import { verifyClaim } from "../verify/lib/runner";
import { ModelCircuitBreakers } from "../verify/lib/openrouter";
import { pickVerifyModels } from "../verify/lib/modelPicker";
import type { CandidateHint } from "@/core/narrationGrounding";

async function main() {
  const flags = parseFlags();
  const limit = Math.min(5, flagNumber(flags, "limit", 5));
  const commit = flags.has("commit");
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("missing_env_OPENROUTER_API_KEY");
  const pool = getDbPool();
  const rows = await selectCandidates(pool, "checked", limit, flagIds(flags, "candidate-ids"));
  const models = await pickVerifyModels({ apiKey, maxPreflights: 8 });
  if (!models) throw new Error("blind_verify_requires_2_model_families");
  const breakers = new ModelCircuitBreakers();
  log(`[publish] candidates=${rows.length} mode=${commit ? "COMMIT" : "DRY-RUN"} models=${models.a.id},${models.b.id}${models.c ? "," + models.c.id : ""}`);
  let wouldPublish = 0, blocked = 0, published = 0, cost = 0, calls = 0;
  for (const row of rows) {
    const pack = evidencePack(row);
    const imageVariants = safeJsonArray<any>(row.checks?.image_generation?.variants).filter((v) => typeof v?.public_url === "string" || typeof v?.storage_path === "string");
    let verification: BlindVerificationSummary | null = null;
    let verifyError: string | null = null;
    try {
      const execution = await verifyClaim({
        claim: { ref: `candidate:${row.id}`, title: pack.title, year: pack.year, place: pack.locationName ?? pack.country ?? "", lat: row.latitude, lon: row.longitude, description: row.description },
        apiKey, models, breakers,
      });
      cost += execution.result.cost_usd; calls += execution.result.calls;
      verification = {
        verdict: execution.consensus.verdict,
        title_ok: execution.consensus.title_ok,
        year_ok: execution.consensus.year_ok,
        place_ok: execution.consensus.place_ok,
        n_sources: execution.consensus.n_sources,
        independent_families: execution.consensus.independent_families,
        sources: execution.result.sources,
        corrected: execution.consensus.corrected,
      };
    } catch (err) {
      verifyError = err instanceof Error ? err.message : String(err);
    }
    const panel = row.checks?.panel ?? {};
    const chrono = row.checks?.chrono ?? {};
    const hints = safeJsonArray<CandidateHint>(row.hints);
    const gate = evaluatePublishGate({
      status: row.status,
      factsLocked: factsLocked(row),
      panelPassed: panel.pass === true,
      negativeControlsClean: panel.negative_controls?.false_certifications === 0,
      imageVariantCount: imageVariants.length,
      chronoClean: chrono.pass === true,
      imageHeld: row.checks?.image_status === "held" || chrono.held === true,
      hints,
      verification,
    });
    if (verifyError) gate.reasons.push(`blind_verify_error:${verifyError.slice(0,80)}`);
    if (gate.wouldPublish) wouldPublish += 1; else blocked += 1;
    const result = {
      candidate_id: row.id, wikidata_qid: row.wikidata_qid, title: pack.title,
      blind_verdict: verification?.verdict ?? "ERROR", families: verification?.independent_families ?? 0,
      would_publish: gate.wouldPublish && !verifyError, reasons: gate.reasons,
      reliability: gate.reliability, dry_run: !commit,
    };
    log(`[publish-result] ${JSON.stringify(result)}`);

    if (commit && gate.wouldPublish && !verifyError) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const eventInsert = await client.query(
          `INSERT INTO events (title,event_year,event_date,description,slug,latitude,longitude,location_name,country,continent,category,theme,real_event,celebrity,status,ai_generated,reliability)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'validated',true,$15) RETURNING id`,
          [pack.title, pack.year, row.event_date, row.description, eventSlugFor(pack.title, pack.year), row.latitude, row.longitude, pack.locationName, pack.country, pack.continent, row.category, row.theme, row.real_event, row.celebrity, gate.reliability]);
        const eventId = eventInsert.rows[0].id as string;
        for (const [index, image] of imageVariants.slice(0,2).entries()) {
          await client.query(
            `INSERT INTO images (event_id,url,storage_path,ai_prompt,negative_prompt,ai_generated,display_order,image_status)
             VALUES ($1,$2,$3,$4,$5,true,$6,'approved')`,
            [eventId, image.public_url ?? null, image.storage_path ?? null, row.ai_prompt, row.negative_prompt, index]);
        }
        for (const [index, hint] of hints.entries()) {
          await client.query(
            `INSERT INTO hints (event_id,type,tier,content,metadata,display_order) VALUES ($1,$2,$3,$4,$5,$6)`,
            [eventId, hint.type, hint.tier, hint.content, hint.metadata ?? null, index + 1]);
        }
        await client.query(
          `INSERT INTO event_fact_checks (event_id,checker,verdict,title_ok,year_ok,place_ok,sources,n_sources,reliability,needs_recheck,metadata)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,jsonb_build_object('protocol','pipeline-s6-v1','corrected',$11::jsonb))`,
          [eventId, `verify:${models.a.id}+${models.b.id}+${models.c?.id ?? "none"}`, verification!.verdict, verification!.title_ok, verification!.year_ok, verification!.place_ok, JSON.stringify(verification!.sources), verification!.n_sources, gate.reliability, gate.needsRecheck, JSON.stringify(verification!.corrected ?? null)]);
        await client.query(`UPDATE generation_candidates SET status='published',event_id=$2,updated_at=now() WHERE id=$1`, [row.id,eventId]);
        await client.query("COMMIT");
        published += 1;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    } else {
      await writeCandidateState(pool, row, { checksPatch: { publish_gate: { ...result, verification, checked_at: new Date().toISOString() } } });
    }
  }
  log(`[publish] done would_publish=${wouldPublish} blocked=${blocked} published=${published} calls=${calls} cost_usd=${cost} mode=${commit ? "COMMIT" : "DRY-RUN"}`);
  await pool.end();
}
main().catch((e) => { logError(`[publish] fatal ${e instanceof Error ? e.message : e}`); process.exit(1); });
