// Pure formatting helpers for the admin Generator candidate list
// (GEN-BUILD-CANDIDLIST-1028-001). No data fetching — unit-testable
// with fixture rows. checks/quota_bucket jsonb shapes are not yet
// defined on this branch (the discovery writer is a parallel task),
// so the summaries below are shape-agnostic and deterministic.

export const CANDIDATE_STATUSES = [
  "new",
  "narrated",
  "checked",
  "published",
  "rejected",
] as const;

export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];

/** Year label: negative years render as "N BCE"; null → "—". */
export function formatEventYear(year: number | null): string {
  if (year === null) return "—";
  return year < 0 ? `${-year} BCE` : String(year);
}

/** timestamptz::text / ISO → "YYYY-MM-DD HH:mm". */
export function formatCreatedAt(iso: string): string {
  return iso.replace("T", " ").slice(0, 16);
}

function scalar(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/**
 * quota_bucket summary. Object → "k=v" pairs (first 3, then "+N more");
 * array → "N entries"; scalar → String(value); null/empty object → "—".
 */
export function summarizeQuotaBucket(bucket: unknown): string {
  if (bucket === null || bucket === undefined) return "—";
  if (Array.isArray(bucket)) {
    return `${bucket.length} entr${bucket.length === 1 ? "y" : "ies"}`;
  }
  if (typeof bucket === "object") {
    const entries = Object.entries(bucket as Record<string, unknown>);
    if (entries.length === 0) return "—";
    const shown = entries
      .slice(0, 3)
      .map(([k, v]) => `${k}=${scalar(v)}`)
      .join(", ");
    return entries.length > 3 ? `${shown} +${entries.length - 3} more` : shown;
  }
  return scalar(bucket);
}

/**
 * checks flags summary: number of flag entries in the jsonb payload.
 * Object/array → entry count as "N flag(s)"; null/malformed → "—".
 */
export function summarizeChecks(checks: unknown): string {
  if (checks === null || checks === undefined) return "—";
  if (typeof checks !== "object" || Array.isArray(checks)) {
    const n = Array.isArray(checks) ? checks.length : -1;
    return n < 0 ? "—" : `${n} flag${n === 1 ? "" : "s"}`;
  }
  const row = checks as Record<string, unknown>;
  const obj = (value: unknown): Record<string, unknown> | null =>
    value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  const parts: string[] = [];
  const narration = obj(row.narration);
  if (narration) parts.push(`narration:${narration.pass === true ? "pass" : "fail"}`);
  const panel = obj(row.panel);
  if (panel) parts.push(`panel:${panel.pass === true ? "pass" : "fail"}`);
  const imageGeneration = obj(row.image_generation);
  if (imageGeneration) {
    const variants = Array.isArray(imageGeneration.variants) ? imageGeneration.variants.length : 0;
    parts.push(`image:${imageGeneration.pass === true ? "pass" : "fail"}/${variants}`);
  }
  const chrono = obj(row.chrono);
  if (chrono) {
    const categories = Array.isArray(chrono.held_categories) ? chrono.held_categories.join("+") : "";
    parts.push(`chrono:${chrono.pass === true ? "clean" : chrono.held === true ? `held:${categories}` : "fail"}`);
  }
  const publishGate = obj(row.publish_gate);
  if (publishGate) parts.push(`blind:${typeof publishGate.blind_verdict === "string" ? publishGate.blind_verdict : "—"}${publishGate.would_publish === true ? " would" : " blocked"}`);
  if (parts.length > 0) return parts.join(" · ");
  const n = Object.keys(row).length;
  return `${n} flag${n === 1 ? "" : "s"}`;
}

/** status → ops-chip classes (new → muted, narrated → warn, checked/published → ok, rejected → bad). */
export function statusChipClass(status: string): string {
  switch (status) {
    case "published":
    case "checked":
      return "ops-chip ops-chip-ok";
    case "rejected":
      return "ops-chip ops-chip-bad";
    case "narrated":
      return "ops-chip ops-chip-warn";
    default:
      return "ops-chip ops-chip-muted";
  }
}
