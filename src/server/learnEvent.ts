// LEARN-BUILD-EVENTMODAL-API-1015-001 / LEARN-BUILD-ABOUTEVENT-RESTRUCTURE-1018-011
//
// Read-only data assembly for GET /api/learn/event/[eventId].
//
// SECURITY MODEL (service-role reads bypass RLS — these checks are the ONLY
// protection against answer leaking):
//   - The route authenticates the caller before reaching this file.
//   - loadEventLearn verifies (a) the session exists and matches the claimed
//     mode, (b) the session belongs to the caller for solo modes, and
//     (c) a round_results row exists for (game_id, player_id, round_index)
//     where round_index is the event's position in the SESSION_CREATED
//     eventIds array — i.e. the caller FINISHED that event's round.
//   - computeExcludedEventIds strips every same-session event the caller has
//     NOT finished from related/nearby lists, so a future round's answer can
//     never leak through a list item.
//
// Query style mirrors src/server/seoEvents.ts (origin/claude/charming-mccarthy-
// tnpb11): dbPool + parameterized SQL, events LEFT JOIN locations.

import { dbPool } from "./db";
import {
  fetchContentTranslations,
  overlayNullableText,
  overlayText,
} from "./contentTranslations";
import { analyzeGuess, reviewHints, summarizeOthers } from "@/core/debrief";
import { RELIABILITY_PLAY_MIN } from "@/core/eventReliability";
import type {
  AssembleEventDebriefInput,
  DebriefAiPlay,
  DebriefHintInput,
  EventDebrief,
  EventLearnResponse,
  LearnClueItem,
  LearnMapPoint,
  LearnMode,
  LearnTimelineItem,
} from "@/core/learnTypes";

// ─────────────────────────────────────────────────────────────────────────────
// PURE HELPERS (unit-tested in learnEvent.test.ts — no DB access)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pass-through for the two hint.metadata keys the learn UI renders —
 * km (where tiers 2/4 landmark distance) and years (when tiers 2/4 year
 * distance). Never ships raw jsonb: anything that is not a finite,
 * non-negative number — or a numeric string for years — is dropped,
 * and no other key survives.
 */
export function sanitizeHintMetadata(
  raw: unknown
): { km?: number; years?: number | string } | undefined {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  const src = raw as Record<string, unknown>;
  const out: { km?: number; years?: number | string } = {};
  const km = src.km;
  if (typeof km === "number" && Number.isFinite(km) && km >= 0) {
    out.km = km;
  }
  const years = src.years;
  if (typeof years === "number" && Number.isFinite(years) && years >= 0) {
    out.years = years;
  } else if (
    typeof years === "string" &&
    years.trim() !== "" &&
    Number.isFinite(Number(years)) &&
    Number(years) >= 0
  ) {
    out.years = years;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function aiGateOpen(params: {
  reliability: number | null;
  validated: boolean;
  retiredAt: string | Date | null;
}): boolean {
  return (
    params.validated &&
    params.retiredAt == null &&
    params.reliability !== null &&
    params.reliability >= RELIABILITY_PLAY_MIN
  );
}

export function toAiPlays(
  rows: readonly (DebriefAiPlay & Record<string, unknown>)[]
): DebriefAiPlay[] {
  return rows.map((row) => ({
    modelDisplayName: row.modelDisplayName,
    guessYear: row.guessYear,
    distanceKm: row.distanceKm,
    yearDiff: row.yearDiff,
    hintsOff: row.hintsOff,
    reasoning: row.reasoning.trim().slice(0, 600),
  }));
}

export function assembleEventDebrief(
  input: AssembleEventDebriefInput
): EventDebrief {
  return {
    analysis: analyzeGuess({
      eventYear: input.eventYear,
      eventLat: input.eventLat,
      eventLng: input.eventLng,
      eventContinent: input.eventContinent,
      guessYear: input.guessYear,
      guessLat: input.guessLat,
      guessLng: input.guessLng,
      guessContinent: input.guessContinent,
      referenceYear: input.referenceYear,
      penaltyWhenRate: input.penaltyWhenRate,
      penaltyWhereRate: input.penaltyWhereRate,
    }),
    hints: reviewHints({
      eventYear: input.eventYear,
      eventLat: input.eventLat,
      eventLng: input.eventLng,
      eventContinent: input.eventContinent,
      guessYear: input.guessYear,
      guessLat: input.guessLat,
      guessLng: input.guessLng,
      guessContinent: input.guessContinent,
      referenceYear: input.referenceYear,
      hints: input.hints,
    }),
    others: summarizeOthers(input.othersRows),
    ai: input.ai === null ? null : [...input.ai],
    aiDifficulty: input.aiDifficulty,
  };
}

/**
 * Session draw positions are round indexes. Any event whose round the caller
 * has NOT completed must be hidden from related/nearby lists — returning it
 * would leak a future round's answer.
 */
export function computeExcludedEventIds(
  sessionEventIds: readonly string[],
  completedRoundIndexes: ReadonlySet<number>
): Set<string> {
  const excluded = new Set<string>();
  sessionEventIds.forEach((id, idx) => {
    if (!completedRoundIndexes.has(idx)) excluded.add(id);
  });
  return excluded;
}

export type LearnCandidate = {
  id: string;
  title: string;
  year: number;
  /** locations.display_name via LEFT JOIN locations; null when no row. */
  location: string | null;
  lat: number | null;
  lng: number | null;
};

export type LearnSelf = {
  id: string;
  title: string;
  year: number;
  location: string | null;
  lat: number | null;
  lng: number | null;
};

/** Great-circle distance in km (haversine). */
export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Candidates minus self, excluded ids and duplicate ids (multi-row joins). */
function eligible(
  candidates: readonly LearnCandidate[],
  selfId: string,
  excluded: ReadonlySet<string>
): LearnCandidate[] {
  const seen = new Set<string>();
  const out: LearnCandidate[] = [];
  for (const c of candidates) {
    if (c.id === selfId || excluded.has(c.id) || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
  }
  return out;
}

function toTimelineItem(
  c: Pick<LearnCandidate, "id" | "title" | "year" | "location">,
  isCurrent: boolean
): LearnTimelineItem {
  return {
    id: c.id,
    title: c.title,
    year: c.year,
    location: c.location,
    isCurrent,
  };
}

/**
 * Timeline around the current event: the `perSide` closest older events
 * (year <= self year), the current event, and the `perSide` closest newer
 * events (year > self year), ordered newest -> oldest. Excluded ids never
 * appear. Ties on year break by title.
 */
export function rankTimeline(
  candidates: readonly LearnCandidate[],
  self: LearnSelf,
  excluded: ReadonlySet<string>,
  perSide = 2
): LearnTimelineItem[] {
  const pool = eligible(candidates, self.id, excluded);
  const byTitle = (a: LearnCandidate, b: LearnCandidate) =>
    a.title.localeCompare(b.title);
  const older = pool
    .filter((c) => c.year <= self.year)
    .sort((a, b) => b.year - a.year || byTitle(a, b))
    .slice(0, perSide);
  const newer = pool
    .filter((c) => c.year > self.year)
    .sort((a, b) => a.year - b.year || byTitle(a, b))
    .slice(0, perSide);
  return [
    ...newer.map((c) => toTimelineItem(c, false)),
    toTimelineItem(self, true),
    ...older.map((c) => toTimelineItem(c, false)),
  ].sort((a, b) => b.year - a.year);
}

/**
 * Map pins: the current event (km 0) + the `limit` events closest by
 * great-circle distance. Only events with coordinates qualify; returns []
 * when the current event itself has none.
 */
export function rankByLocation(
  candidates: readonly LearnCandidate[],
  self: LearnSelf,
  excluded: ReadonlySet<string>,
  limit = 4
): LearnMapPoint[] {
  if (self.lat == null || self.lng == null) return [];
  const origin = { lat: self.lat, lng: self.lng };
  const near = eligible(candidates, self.id, excluded)
    .filter((c) => c.lat != null && c.lng != null)
    .map((c) => ({
      c,
      km: haversineKm(origin, { lat: c.lat as number, lng: c.lng as number }),
    }))
    .sort((a, b) => a.km - b.km || a.c.title.localeCompare(b.c.title))
    .slice(0, limit)
    .map(({ c, km }) => ({
      id: c.id,
      title: c.title,
      year: c.year,
      location: c.location,
      lat: c.lat as number,
      lng: c.lng as number,
      km: Math.round(km),
      isCurrent: false,
    }));
  return [
    {
      id: self.id,
      title: self.title,
      year: self.year,
      location: self.location,
      lat: self.lat,
      lng: self.lng,
      km: 0,
      isCurrent: true,
    },
    ...near,
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// MODE EVIDENCE — "player finished this event's round in this game"
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Per-mode ownership/consistency evidence, all DB-derived:
 *   compete  → sessions.mode is a multiplayer mode ('sync'|'async'|'compete')
 *   practice → sessions.mode='practice' — including journey games, which
 *              share mode='practice' (LEARN-WIRE-CTA-1015-004; journey's own
 *              mode string keeps the journey_playthroughs requirement)
 *   daily    → sessions.mode='daily' AND a daily_attempts row exists for
 *              (game_id, player_id)
 *   journey  → a journey_playthroughs row exists for (session_id, player_id)
 */
async function sessionMatchesMode(
  gameId: string,
  playerId: string,
  mode: LearnMode
): Promise<boolean> {
  switch (mode) {
    case "compete": {
      const r = await dbPool.query<{ mode: string }>(
        `SELECT mode FROM sessions WHERE game_id = $1`,
        [gameId]
      );
      const m = r.rows[0]?.mode;
      return m === "sync" || m === "async" || m === "compete";
    }
    case "practice": {
      const r = await dbPool.query<{ ok: boolean }>(
        `SELECT EXISTS(SELECT 1 FROM sessions WHERE game_id = $1 AND mode = 'practice')
              AS ok`,
        [gameId]
      );
      return r.rows[0]?.ok === true;
    }
    case "daily": {
      const r = await dbPool.query<{ ok: boolean }>(
        `SELECT EXISTS(SELECT 1 FROM sessions WHERE game_id = $1 AND mode = 'daily')
              AND EXISTS(SELECT 1 FROM daily_attempts WHERE game_id = $1 AND player_id = $2)
              AS ok`,
        [gameId, playerId]
      );
      return r.rows[0]?.ok === true;
    }
    case "journey": {
      const r = await dbPool.query<{ ok: boolean }>(
        `SELECT EXISTS(
           SELECT 1 FROM journey_playthroughs
           WHERE session_id = $1 AND player_id = $2
         ) AS ok`,
        [gameId, playerId]
      );
      return r.rows[0]?.ok === true;
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// LOAD
// ─────────────────────────────────────────────────────────────────────────────

export type EventLearnResult =
  | { status: "ok"; data: EventLearnResponse }
  | { status: "forbidden" }
  | { status: "not_found" };

export async function loadEventLearn(params: {
  eventId: string;
  gameId: string;
  playerId: string;
  mode: LearnMode;
  lang?: string | null;
}): Promise<EventLearnResult> {
  const { eventId, gameId, playerId, mode, lang = null } = params;

  if (!(await sessionMatchesMode(gameId, playerId, mode))) {
    return { status: "forbidden" };
  }

  // SESSION_CREATED payload pins the session's draw; position = round index.
  const sessionRes = await dbPool.query<{ event_ids: string[] | null }>(
    `SELECT payload->'eventIds' AS event_ids
     FROM round_events
     WHERE game_id = $1 AND event_type = 'SESSION_CREATED'
     ORDER BY id ASC
     LIMIT 1`,
    [gameId]
  );
  const sessionEventIds = sessionRes.rows[0]?.event_ids;
  if (!Array.isArray(sessionEventIds)) {
    return { status: "forbidden" };
  }

  const targetRoundIndex = sessionEventIds.indexOf(eventId);
  if (targetRoundIndex < 0) {
    // The event is not part of this game at all.
    return { status: "forbidden" };
  }

  // Canonical per-player completion evidence: a round_results row exists only
  // for players who committed (or were closed out absent) that round.
  const completedRes = await dbPool.query<{
    round_index: number;
    scoring_reference_year: number | null;
    year_guess: number | null;
    location_lat: number | null;
    location_lng: number | null;
    absent: boolean | null;
    acc_penalty_when_rate: number | null;
    acc_penalty_where_rate: number | null;
  }>(
    `SELECT rr.round_index,
            s.scoring_reference_year,
            rc.year_guess,
            rc.location_lat,
            rc.location_lng,
            rc.absent,
            rc.acc_penalty_when_rate,
            rc.acc_penalty_where_rate
     FROM round_results rr
     LEFT JOIN sessions s ON s.game_id = rr.game_id
     LEFT JOIN round_commits rc
       ON rc.game_id = rr.game_id
      AND rc.player_id = rr.player_id
      AND rc.round_index = $3
     WHERE rr.game_id = $1 AND rr.player_id = $2`,
    [gameId, playerId, targetRoundIndex]
  );
  const completedRoundIndexes = new Set(completedRes.rows.map((r) => r.round_index));
  if (!completedRoundIndexes.has(targetRoundIndex)) {
    return { status: "forbidden" };
  }

  const excluded = computeExcludedEventIds(sessionEventIds, completedRoundIndexes);

  const eventRes = await dbPool.query<{
    description: string | null;
    title: string;
    event_year: number;
    latitude: number | null;
    longitude: number | null;
    display_name: string | null;
    continent: string | null;
  }>(
    `SELECT e.description, e.title, e.event_year,
            l.latitude, l.longitude, l.display_name, l.continent
     FROM events e
     LEFT JOIN locations l ON l.event_id = e.id
     WHERE e.id = $1::uuid AND e.status = 'validated'
     LIMIT 1`,
    [eventId]
  );
  const row = eventRes.rows[0];
  if (!row) {
    return { status: "not_found" };
  }

  const imageRes = await dbPool.query<{ url: string | null }>(
    `SELECT url
     FROM images
     WHERE event_id = $1::uuid
     ORDER BY display_order, created_at
     LIMIT 1`,
    [eventId]
  );

  const hintsRes = await dbPool.query<{
    id: string;
    tier: number;
    type: string;
    content: string;
    metadata: unknown;
    used: boolean | null;
  }>(
    `SELECT h.id, h.tier, h.type, h.content, h.metadata,
            (rh.hint_id IS NOT NULL) AS used
     FROM hints h
     LEFT JOIN round_hints rh
       ON rh.hint_id = h.id
      AND rh.game_id = $2::uuid
      AND rh.player_id = $3::uuid
      AND rh.round_index = $4
     WHERE h.event_id = $1::uuid AND h.type IN ('when', 'where')
     ORDER BY h.tier ASC, h.display_order ASC`,
    [eventId, gameId, playerId, targetRoundIndex]
  );
  // Tier map: when tier4 = contemporary event, where tier4 = nearby landmark
  // (each with km/years metadata). when tier2 (historical event) and where
  // tier2 (remote landmark) are intentionally not shipped. Tier 5 content is ONE
  // comma-separated clue string per type (split client side by splitClueList).
  // Tiers 1/3 are not part of the new contract.
  let yearClues: string | null = null;
  let yearCluesHintId: string | null = null;
  let locationClues: string | null = null;
  let locationCluesHintId: string | null = null;
  let contemporaryEvent: LearnClueItem | null = null;
  let contemporaryEventHintId: string | null = null;
  let nearbyLandmark: LearnClueItem | null = null;
  let nearbyLandmarkHintId: string | null = null;
  for (const h of hintsRes.rows) {
    if (h.tier === 5) {
      if (h.type === "when" && yearClues === null) {
        yearClues = h.content;
        yearCluesHintId = h.id;
      } else if (h.type === "where" && locationClues === null) {
        locationClues = h.content;
        locationCluesHintId = h.id;
      }
      continue;
    }
    if (h.tier !== 2 && h.tier !== 4) continue;
    const metadata = sanitizeHintMetadata(h.metadata);
    const item: LearnClueItem = {
      content: h.content,
      ...(metadata ? { metadata } : {}),
    };
    if (h.tier !== 4) continue;
    if (h.type === "when") {
      if (contemporaryEvent === null) {
        contemporaryEvent = item;
        contemporaryEventHintId = h.id;
      }
    } else if (nearbyLandmark === null) {
      nearbyLandmark = item;
      nearbyLandmarkHintId = h.id;
    }
  }

  const candidatesRes = await dbPool.query<{
    id: string;
    title: string;
    event_year: number;
    display_name: string | null;
    latitude: number | null;
    longitude: number | null;
  }>(
    `SELECT e.id, e.title, e.event_year, l.display_name, l.latitude, l.longitude
     FROM events e
     LEFT JOIN locations l ON l.event_id = e.id
     WHERE e.status = 'validated' AND e.retired_at IS NULL AND e.id <> $1::uuid`,
    [eventId]
  );
  const candidates: LearnCandidate[] = candidatesRes.rows.map((c) => ({
    id: c.id,
    title: c.title,
    year: c.event_year,
    location: c.display_name,
    lat: c.latitude,
    lng: c.longitude,
  }));
  const self: LearnSelf = {
    id: eventId,
    title: row.title,
    year: row.event_year,
    location: row.display_name,
    lat: row.latitude,
    lng: row.longitude,
  };

  const data: EventLearnResponse = {
    title: row.title,
    description: row.description,
    canonical: {
      title: row.title,
      description: row.description,
      year: row.event_year,
      locationName: row.display_name,
      imageUrl: imageRes.rows[0]?.url ?? null,
    },
    yearClues,
    locationClues,
    contemporaryEvent,
    nearbyLandmark,
    timeline: rankTimeline(candidates, self, excluded),
    mapPoints: rankByLocation(candidates, self, excluded),
  };

  const completionEvidence = completedRes.rows[0];
  const referenceYear = completionEvidence?.scoring_reference_year;
  if (typeof referenceYear === "number" && Number.isFinite(referenceYear)) {
    try {
      const guessLat = completionEvidence?.location_lat ?? null;
      const guessLng = completionEvidence?.location_lng ?? null;
      let guessContinent: string | null = null;

      if (guessLat !== null && guessLng !== null) {
        // Continent proxy: no polygon dataset is used; this is only the nearest
        // validated event location's continent within 1500 km.
        const continentRes = await dbPool.query<{
          continent: string | null;
          distance_km: number;
        }>(
          `WITH distances AS (
             SELECT l.continent,
                    2 * 6371 * asin(least(1, sqrt(
                      power(sin(radians(l.latitude - $1::float8) / 2), 2) +
                      cos(radians($1::float8)) * cos(radians(l.latitude)) *
                      power(sin(radians(l.longitude - $2::float8) / 2), 2)
                    ))) AS distance_km
             FROM locations l
             JOIN events e ON e.id = l.event_id
             WHERE e.status = 'validated'
               AND l.continent IS NOT NULL
               AND l.latitude IS NOT NULL
               AND l.longitude IS NOT NULL
           )
           SELECT continent, distance_km
           FROM distances
           WHERE distance_km <= 1500
           ORDER BY distance_km ASC
           LIMIT 1`,
          [guessLat, guessLng]
        );
        guessContinent = continentRes.rows[0]?.continent ?? null;
      }

      const othersRes = await dbPool.query<{
        year_diff: number | null;
        distance_km: number | null;
      }>(
        `WITH recent_session_created AS (
           SELECT game_id, payload
           FROM round_events
           WHERE event_type = 'SESSION_CREATED'
           ORDER BY id DESC
           LIMIT 2500
         ),
         event_rounds AS (
           SELECT sc.game_id, (x.ordinality - 1)::int AS round_index
           FROM recent_session_created sc
           CROSS JOIN LATERAL jsonb_array_elements_text(sc.payload->'eventIds') WITH ORDINALITY
             AS x(event_id, ordinality)
           WHERE x.event_id = $1::text
         )
         SELECT rr.year_diff, rr.distance_km
         FROM event_rounds er
         JOIN round_results rr
           ON rr.game_id = er.game_id
          AND rr.round_index = er.round_index
         WHERE rr.player_id <> $2::uuid
           AND rr.year_diff IS NOT NULL
           AND rr.distance_km IS NOT NULL`,
        [eventId, playerId]
      );

      const aiGateRes = await dbPool.query<{
        reliability: number | null;
        n_models: number | null;
        avg_difficulty_score: string | number | null;
        retired_at: string | Date | null;
      }>(
        `SELECT r.reliability, d.n_models, d.avg_difficulty_score, e.retired_at
         FROM event_reliability r
         JOIN events e ON e.id = r.event_id
         LEFT JOIN ai_event_ai_difficulty d ON d.event_id = r.event_id
         WHERE r.event_id = $1::uuid
         LIMIT 1`,
        [eventId]
      );
      const gate = aiGateRes.rows[0];
      let ai: DebriefAiPlay[] | null = null;
      let aiDifficulty: number | null = null;
      if (
        aiGateOpen({
          reliability: gate?.reliability ?? null,
          validated: true,
          retiredAt: gate?.retired_at ?? null,
        })
      ) {
        const aiRowsRes = await dbPool.query<DebriefAiPlay & Record<string, unknown>>(
          `WITH eligible AS (
             SELECT p.name AS "modelDisplayName",
                    ab.guess_year AS "guessYear",
                    ab.distance_km AS "distanceKm",
                    ab.year_diff AS "yearDiff",
                    ab.hints_off AS "hintsOff",
                    ab.reasoning,
                    ab.distance_km AS sort_distance_km
             FROM ai_answer_bank ab
             JOIN ai_players p ON p.id = ab.ai_player_id
             WHERE ab.event_id = $1::uuid
               AND ab.error IS NULL
               AND ab.distance_km IS NOT NULL
               AND length(trim(ab.reasoning)) > 40
           ),
           ranked AS (
             SELECT eligible.*,
                    row_number() OVER (ORDER BY sort_distance_km ASC) AS closest_row,
                    row_number() OVER (ORDER BY sort_distance_km DESC) AS furthest_row
             FROM eligible
           )
           SELECT "modelDisplayName", "guessYear", "distanceKm", "yearDiff", "hintsOff", reasoning
           FROM ranked
           WHERE closest_row = 1 OR furthest_row = 1
           ORDER BY sort_distance_km ASC`,
          [eventId]
        );
        ai = toAiPlays(aiRowsRes.rows);
        const nModels = gate?.n_models ?? 0;
        const difficultyScore = gate?.avg_difficulty_score;
        aiDifficulty =
          nModels >= 3 && difficultyScore !== null && difficultyScore !== undefined
            ? Number(difficultyScore)
            : null;
      }

      const debriefHints: DebriefHintInput[] = hintsRes.rows
        .filter((h) => h.type === "when" || h.type === "where")
        .map((h) => ({
          id: h.id,
          tier: h.tier,
          type: h.type as "when" | "where",
          content: h.content,
          used: h.used === true,
        }));

      data.debrief = assembleEventDebrief({
        eventYear: row.event_year,
        eventLat: row.latitude,
        eventLng: row.longitude,
        eventContinent: row.continent,
        referenceYear,
        guessYear: completionEvidence?.year_guess ?? null,
        guessLat,
        guessLng,
        guessContinent,
        penaltyWhenRate: completionEvidence?.acc_penalty_when_rate ?? 0,
        penaltyWhereRate: completionEvidence?.acc_penalty_where_rate ?? 0,
        hints: debriefHints,
        othersRows: othersRes.rows.map((r) => ({
          yearError: Number(r.year_diff),
          distanceKm: Number(r.distance_km),
        })),
        ai,
        aiDifficulty,
      });
    } catch {
      console.error("[learnEvent] debrief assembly failed");
    }
  }

  // Defense in depth: never ship an unfinished same-session event id.
  for (const item of [...data.timeline, ...data.mapPoints]) {
    if (excluded.has(item.id)) {
      throw new Error("[learnEvent] exclusion invariant violated");
    }
  }

  // I18N-BUILD-OVERLAYCORE-1123-852: hash-checked translation overlay.
  // lang null/English -> fetchContentTranslations runs zero queries and the
  // payload stays byte-identical English. Translations are applied AFTER
  // ranking/truncation so only rendered items are fetched and overlaid;
  // ordering stays the English ordering.
  if (lang) {
    const overlay = await fetchContentTranslations(
      [
        eventId,
        ...data.timeline.map((item) => item.id),
        ...data.mapPoints.map((item) => item.id),
      ],
      lang
    );
    const hintTr = (id: string | null) =>
      id === null ? undefined : overlay.hints.get(id)?.content;
    const selfOverlay = overlay.events.get(eventId);
    data.title = overlayNullableText(data.title, selfOverlay?.title);
    data.description = overlayNullableText(
      data.description,
      selfOverlay?.description
    );
    data.yearClues = overlayNullableText(yearClues, hintTr(yearCluesHintId));
    data.locationClues = overlayNullableText(
      locationClues,
      hintTr(locationCluesHintId)
    );
    if (contemporaryEvent !== null && contemporaryEventHintId !== null) {
      contemporaryEvent.content = overlayText(
        contemporaryEvent.content,
        hintTr(contemporaryEventHintId)
      );
    }
    if (nearbyLandmark !== null && nearbyLandmarkHintId !== null) {
      nearbyLandmark.content = overlayText(
        nearbyLandmark.content,
        hintTr(nearbyLandmarkHintId)
      );
    }
    for (const hint of data.debrief?.hints ?? []) {
      hint.content = overlayText(hint.content, overlay.hints.get(hint.id)?.content);
    }
    for (const item of data.timeline) {
      item.title = overlayText(item.title, overlay.events.get(item.id)?.title);
    }
    for (const item of data.mapPoints) {
      item.title = overlayText(item.title, overlay.events.get(item.id)?.title);
      item.location = overlayNullableText(
        item.location,
        overlay.locations.get(item.id)?.displayName
      );
    }
  }

  return { status: "ok", data };
}
