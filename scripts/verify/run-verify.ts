import dotenv from "dotenv";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { resolve } from "path";
import { Pool } from "pg";
import type { VerifyClaim } from "../../src/core/verifyTypes";
import { runClaimsMode, runEventsMode, runProbeMode } from "./lib/runner";

function parseArgs(argv: string[]): Map<string, string> {
  const flags = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const eq = arg.indexOf("=");
    if (eq > 2) flags.set(arg.slice(2, eq), arg.slice(eq + 1));
    else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) flags.set(arg.slice(2), argv[++i]);
    else flags.set(arg.slice(2), "true");
  }
  return flags;
}

function loadEnv(flags: Map<string, string>): void {
  const explicit = flags.get("env-file");
  const candidates = explicit ? [explicit] : [".env.local", "D:/GH-NEW2/.env.local"];
  for (const file of candidates) {
    const path = resolve(file);
    if (existsSync(path)) dotenv.config({ path, quiet: true });
  }
}

function redact(value: string): string {
  let out = value;
  for (const [name, secret] of Object.entries(process.env)) {
    if (!secret || secret.length < 8 || !/KEY|SECRET|TOKEN|PASSWORD|CONNECTION|PRIVATE/i.test(name)) continue;
    out = out.split(secret).join("[redacted]");
  }
  const privateKeyBlock = new RegExp(`${"-".repeat(5)}BEGIN[\\s\\S]*?${"-".repeat(5)}END[^\\n]*`, "g");
  return out
    .replace(privateKeyBlock, "[redacted]")
    .replace(/eyJ[A-Za-z0-9_-]{10,}/g, "[redacted]")
    .replace(/sk-or-[A-Za-z0-9-]+/g, "[redacted]")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/token=[^&\s]+/gi, "token=[redacted]")
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted]");
}

function print(value: unknown): void {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  console.log(redact(text));
}

function validClaim(row: unknown, index: number): VerifyClaim {
  if (!row || typeof row !== "object") throw new Error(`claims[${index}]_invalid`);
  const input = row as Record<string, unknown>;
  if (typeof input.ref !== "string" || typeof input.title !== "string" || !Number.isInteger(input.year)) {
    throw new Error(`claims[${index}]_invalid`);
  }
  return {
    ref: input.ref,
    title: input.title,
    year: input.year as number,
    place: typeof input.place === "string" ? input.place : null,
    lat: typeof input.lat === "number" ? input.lat : null,
    lon: typeof input.lon === "number" ? input.lon : null,
    description: typeof input.description === "string" ? input.description : null,
  };
}

async function main(): Promise<void> {
  const flags = parseArgs(process.argv.slice(2));
  loadEnv(flags);
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("missing_env_OPENROUTER_API_KEY");

  if (flags.has("probe")) {
    const probe = await runProbeMode({ apiKey });
    for (const row of probe.adapters as Array<Record<string, unknown>>) {
      print(`PROBE_ADAPTER adapter=${row.adapter} ok=${row.ok} status=${row.status} latency_ms=${row.latency_ms} hits=${row.hit_count} domains=${(row.domains as string[]).join(",")} error=${row.error ?? "none"}`);
    }
    for (const row of probe.models as Array<Record<string, unknown>>) {
      print(`PROBE_MODEL role=${row.role} model=${row.model} family=${row.family} ok=${row.ok} status=${row.status}`);
    }
    print({ probe: "ok", preflight: probe.preflight, candidate_count: probe.candidate_count });
    return;
  }

  if (flags.has("claims-file")) {
    const inputPath = flags.get("claims-file");
    const outPath = flags.get("out");
    if (!inputPath || !outPath) throw new Error("claims_file_and_out_required");
    const raw = JSON.parse(readFileSync(resolve(inputPath), "utf8")) as unknown;
    if (!Array.isArray(raw)) throw new Error("claims_file_not_array");
    const claims = raw.map(validClaim);
    const run = await runClaimsMode({ claims, apiKey, maxCalls: 60 });
    writeFileSync(resolve(outPath), redact(JSON.stringify(run.results, null, 2)) + "\n");
    print({
      mode: "claims",
      items: run.results.length,
      calls: run.results.reduce((sum, row) => sum + row.calls, 0) + run.preflight_calls,
      preflight_calls: run.preflight_calls,
      cost_usd: run.results.reduce((sum, row) => sum + row.cost_usd, 0),
      verdicts: run.results.reduce<Record<string, number>>((acc, row) => {
        acc[row.verdict] = (acc[row.verdict] ?? 0) + 1;
        return acc;
      }, {}),
      models: { a: run.models.a.id, b: run.models.b.id, c: run.models.c?.id ?? null },
      results: run.results,
    });
    return;
  }

  if (flags.has("events")) {
    const conn = process.env.SUPABASE_DB_CONNECTION;
    if (!conn) throw new Error("missing_env_SUPABASE_DB_CONNECTION");
    const pool = new Pool({ connectionString: conn, ssl: { rejectUnauthorized: false }, max: 2 });
    try {
      const result = await runEventsMode({ apiKey, pool, write: flags.has("write"), trigger: flags.get("trigger") ?? "manual" });
      print(result);
    } finally {
      await pool.end();
    }
    return;
  }

  throw new Error("mode_required_probe_claims_or_events");
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : "error";
  console.error(redact(`VERIFY_ERROR ${message.slice(0, 160)}`));
  process.exitCode = 1;
});
