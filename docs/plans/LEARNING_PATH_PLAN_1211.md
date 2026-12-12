# Learning-Path Plan — era/region/clue vocabulary, `event_lessons`, Journey as an era path

**Task:** LRN-PLAN-LEARNINGPATH-1211-975 (planning only — no code, no migrations applied, no DB access)
**Base:** origin/main `3ad8815d` read on 2026-12-11. Every claim below cites `file:line` or a migration filename at that revision. Facts the CTO prompt supplied but this repository cannot prove are marked **[CTO-input]**; anything the repository cannot answer is marked **UNVERIFIED** and repeated in §6.

**Product goal (CTO prompt):** teach players history and keep them coming back, Duolingo-style — path, lessons, review of weak areas — **without** hearts, energy, cooldowns, or XP loss. Content honesty rule: nothing may be called "verified" or "human-reviewed"; the catalog is AI-generated and may contain errors (`src/i18n/ai-notice.guard.test.ts:26-27` bans exactly those claims in copy).

**Event-year distribution used throughout [CTO-input, not DB-verified — this task forbids DB access]:**

| year range | events in play |
|---|---|
| < 500 | 15 |
| 500–1499 | 35 |
| 1500–1799 | 54 |
| 1800–1899 | 78 |
| 1900–1949 | 391 |
| 1950–1989 | 344 |
| 1990+ | 243 |

Total 1,160; 84% are from 1900 or later. Cross-check problem: `src/core/pipelineRegistry.ts:117` says 2,108 of 2,183 events were "in play" at the 2026-11-26 measurement, not 1,160 — the two counts use different definitions. Partial resolution from repo evidence: the `docs/PROGRESS.md` row for EDQ-BUILD-CORRECTIONLOOP-1126-898 records a same-period production measurement of "pool95 95, in-play 1160" — i.e. 1,160 is real, and it is the *fully-constrained playable* count (consistent with the `events.ts:40-46` draw filter: validated + non-retired + coordinates + firebasestorage image), while the registry's 2,108 counts rows that merely exist with `retired_at` null. The same measurement implies the reliability ≥ 95 pool was on the order of **95 events** at that date — the lesson-generation input pool is small (see §3.4, CTO Q2/Q5). All boundary math below uses the CTO distribution because that is what the prompt instructs; if the real distribution differs, the *shape* of the argument (dense after 1900, thin before) survives but per-era stage sizing in §4 must be re-derived.

---

## 1. Vocabulary inventory

### 1.1 Every place that defines or consumes era / region buckets

Protected = listed in `scripts/dev/protected-files.txt:1-15` (or a parent glob there).

**Era vocabularies — three distinct bucket systems exist plus one stray id:**

| # | File:line | Buckets | Consumers | Protected |
|---|---|---|---|---|
| E1 | `src/components/compete/LobbySection.tsx:135-146` | 5 eras `ancient/medieval/earlymodern/modern/contemporary`, bounds −3000/476/1492/1789/1945/now | Same file's era rail (`LobbySection.tsx:284-327`); emitted as `(selectedEras, yearMin, yearMax)` triple at `LobbySection.tsx:308` | **yes** (`src/components/compete/**`) |
| E2 | `src/components/practice/PracticeSettingsModal.tsx:19-27` | identical copy of the E1 array (labels duplicated in English, not i18n keys) | practice settings modal; `erasToYearRange`/`yearsToEras` at `PracticeSettingsModal.tsx:47-67` | no |
| E3 | `src/components/practice/practiceSettings.ts:11,17-20` | same 5 ids as a fallback list; year fallback −3000 | localStorage practice settings (`practiceSettings.ts:14-37`) | no |
| E4 | `src/components/compete/SessionComplete.tsx:484-500` | same 5 eras as a local `eraForYear` + `ERA_META` display table, thresholds `<476/<1492/<1789/<1945` | final-results "When" XP/accuracy breakdown `SessionComplete.tsx:561-584` | **yes** |
| E5 | `src/core/journeyRules.ts:114-124` | same 5 eras, thresholds *mirrored* from E4 (comment at `journeyRules.ts:110-113` admits "protected file — mirrored, not imported") | journey stage-card era subtitle: `src/app/journey/page.tsx:486-488`, `src/components/home/JourneyCard.tsx:163-165` | no |
| E6 | `src/app/prototype/final-results/page.tsx:105-126` | same 5 eras, third copy | prototype page only | no (prototype) |
| E7 | `src/app/api/prototype/lobby-images/route.ts:18-34` | same 5 era year-ranges + 6 region mappings, fourth copy | prototype lobby-images API | no (prototype) |
| E8 | `src/core/useEraRegionImages.ts:8-23` | stock-image keys for the same 5 era ids + 6 region ids | imported by E1 (`LobbySection.tsx` via ERA_STOCK_IMAGES), E2 (`PracticeSettingsModal.tsx:7`), E4 (`SessionComplete.tsx:19`) | no |
| E9 | `src/server/sessionCore.ts:2568` | the 5 ids hardcoded as `validEras` in `setCompeteEraSelection`; fallback literal repeated at `sessionCore.ts:266` | session era updates + snapshot mapping | **yes** (`src/server/sessionCore.ts`) |
| E10 | `src/server/getGameState.ts:335` | the 5 ids hardcoded as fallback when `selected_eras` is absent | all snapshots | **yes** (`src/server/getGameState.ts`) |
| E11 | `src/i18n/en.json:510-514` (+ the same keys in all 11 locale files) | `era_ancient … era_contemporary` display strings | E4/E5 consumers via `tGame(...)` | no |
| E12 | `src/core/factLock.ts:44-74` | **different system:** 7 buckets `BCE, 0-999, 1000-1499, 1500-1799, 1800-1899, 1900-1949, 1950+` with its own `eraForYear` (negative year = before year 1, Wikidata convention); `RELAXED_SITELINK_ERAS` at `factLock.ts:56-60` | generation harvest (`scripts/generation/harvest-wikidata.ts:29-37`), admin pipeline KPI (`src/app/admin/dashboard/pipeline/pipelineQueries.ts:1,209-225`) | no |
| E13 | `scripts/ai-players/sql/seed_benchmark_set_v1.sql:73-80` | **third system:** 6 strata `pre_1500 / 1500_1799 / 1800_1899 / 1900_1949 / 1950_1989 / 1990_plus` | bench-v1 stratification only | no |
| E14 | `scripts/test/playwright/specs/daily-golden-path.spec.ts:176-183` | inserts `selected_eras` including **`'prehistoric'`** — a 6th id that exists in no application vocabulary | test seed only; reveals there is no enforced validation of era ids end-to-end | no |

**Region vocabularies — one canonical-ish continent list, several divergent projections:**

| # | File:line | Buckets | Consumers | Protected |
|---|---|---|---|---|
| R1 | `src/server/events.ts:13-21` | 7 continents `Africa/Antarctica/Asia/Europe/North America/Oceania/South America` (display-name strings) | `fetchEventsWithDetails` baseline filter `events.ts:68-76` — the single authoritative gameplay region filter, shared by all modes through `fetchRandomEventsForSession` | no |
| R2 | `src/components/compete/LobbySection.tsx:148-156` | 6 chips; `oceania_antarctica` merges two R1 continents; emits **continent display names** not ids (`LobbySection.tsx:396-401`) | lobby region rail; `setCompeteRegionSelection` | **yes** |
| R3 | `src/components/practice/PracticeSettingsModal.tsx:29-37` | identical 6-chip copy | practice modal; emits `[]` (= all) or continent names at `PracticeSettingsModal.tsx:210-217` | no |
| R4 | `src/i18n/en.json:515-522` | **7** continent keys `region_africa/antarctica/asia/europe/north_america/oceania/south_america` + `unknown_region` — note the chip/continent mismatch: there is no `region_oceania_antarctica` key and no chip for the two separate continents | results breakdown `SessionComplete.tsx:601-604` | no |
| R5 | `src/components/compete/SessionComplete.tsx:506-514` | `REGION_META` keyed by R1 display names, with `Oceania` and `Antarctica` sharing the `oceania_antarctica` stock image | "Where" XP/accuracy breakdown `SessionComplete.tsx:586-611` | **yes** |
| R6 | `src/core/continents.ts:6-80` | same 7 continent names derived from ISO-3166 alpha-2 + transcontinental coordinate overrides (RU/TR/KZ/EG/GE/AM …) | generation harvester only (`scripts/generation/harvest-wikidata.ts:28`) | no |
| R7 | `scripts/ai-players/sql/seed_benchmark_set_v1.sql:81-86` | **not continents at all:** latitude sign × longitude bands `180W_60W / 60W_60E / 60E_180E` | bench-v1 stratification | no |
| R8 | `supabase/migrations/20260630000000_add_selected_regions_to_sessions.sql` | storage for the R2/R3 selection (continent display names; `[]` = all) | `sessionCore.ts:2636-2722` | n/a (migration) |

**Additional drift facts needed for the migration path:**

- `createCompeteSession` draws with `input.selectedRegions` (`sessionCore.ts:1497-1504`) and stores `year_min/year_max` — but the INSERT at `sessionCore.ts:1550-1552` writes **neither `selected_eras` nor `selected_regions`**, and neither create route passes `selectedEras` at all (`src/app/api/practice/create/route.ts:36-44`, `src/app/api/compete/create/route.ts:32-41`). Era choice at creation therefore survives only as the continuous `year_min/year_max` range; the stored `selected_eras` array is written only by the lobby-era update path (`sessionCore.ts:2577-2584`).
- Era selection is **not** a union filter: the lobby collapses the selected era set to `min(yearMin)..max(yearMax)` (`LobbySection.tsx:302-308`), so selecting `ancient` + `contemporary` silently includes everything in between. Any vocabulary redesign must either preserve this continuous-range semantics honestly or implement true union filtering (a draw change in protected `sessionCore.ts`/`events.ts`).
- Region-vs-country aliasing: `events.ts:110` exposes `l.country as region` on the event record, while round results use `ev?.continent` (`sessionCore.ts:692`). `SessionComplete.tsx:600-604` keys its region breakdown by *continent* display name. Same word, two meanings — drift.
- `sessions.selected_eras` has **no creating migration** anywhere in `supabase/migrations/` or `scripts/migrations/` (grep finds only reads/writes) — **UNVERIFIED** which migration created the column in prod (CTO Q3).

### 1.2 Proposed owner module

**ONE new module: `src/core/eraRegionVocabulary.ts`** — pure, isomorphic, no I/O (same shape as `journeyRules.ts:1-5`). It owns:

```ts
// Canonical eras — signed years, half-open [yearMin, yearMax). No BC/BCE.
export const ERAS = [
  { id: "ancient",        yearMin: null,  yearMax: 500  },  // null = unbounded past
  { id: "medieval",       yearMin: 500,   yearMax: 1500 },
  { id: "earlymodern",    yearMin: 1500,  yearMax: 1800 },
  { id: "industrial",     yearMin: 1800,  yearMax: 1900 },
  { id: "earlytwentieth", yearMin: 1900,  yearMax: 1950 },
  { id: "postwar",        yearMin: 1950,  yearMax: 1990 },
  { id: "contemporary",   yearMin: 1990,  yearMax: null },  // null = open-ended
] as const;
export type EraId = (typeof ERAS)[number]["id"];

export function eraForYear(signedYear: number): EraId;        // deterministic, total
export function eraRangeFor(id: EraId): { yearMin: number | null; yearMax: number | null };

export const CONTINENT_IDS = [
  "africa", "antarctica", "asia", "europe",
  "north_america", "oceania", "south_america",
] as const;
export type ContinentId = (typeof CONTINENT_IDS)[number];
export function continentIdForDisplayName(name: string): ContinentId | null;  // "North America" -> north_america
export const REGION_CHIP_GROUPS: readonly { id: string; continents: readonly ContinentId[] }[];
// presentation grouping only — e.g. oceania_antarctica = { oceania, antarctica }
```

**Boundary justification (CTO distribution):** the catalog is 84% post-1900. A learning path needs resolution where the content is: three post-1900 eras (`earlytwentieth` 391, `postwar` 344, `contemporary` 243 — 978 events) and four coarser pre-1900 eras (`industrial` 78, `earlymodern` 54, `medieval` 35, `ancient` 15 — 182 events). The boundaries are round century/half-century numbers (500/1500/1800/1900/1950/1990) because (a) they are exactly the buckets of the CTO-provided distribution, (b) they already exist in the repo's benchmark stratification (`seed_benchmark_set_v1.sql:73-80` uses 1500/1800/1900/1950/1990 — five of the six boundaries match exactly), and (c) round numbers are teachable, which matters because era recognition is the skill being taught. The price is divergence from the current UI's eventful boundaries (476/1492/1789/1945); the alternative of keeping those is a product judgment — see §6 Lolo Q1.

**Region vocabulary:** canonical ids are the 7 lowercase continent ids above. The only content-level truth is `locations.continent` display-name strings filtered by `events.ts:13-21`; the module owns the display-name ↔ id mapping so that chips, i18n keys, and `REGION_META` stop being parallel copies. `oceania_antarctica` is demoted to a *presentation grouping* of two canonical ids, and `unknown_region` stays a display fallback, never a vocabulary id.

### 1.3 Mapping of every existing vocabulary to the canonical one

| Source vocabulary | Source bucket | Canonical mapping | Caveat |
|---|---|---|---|
| UI 5-era (E1–E11) | `ancient` (−3000–476) | `ancient` | boundary shift: years 476–499 move from legacy `medieval` into canonical `ancient` |
| | `medieval` (476–1492) | `medieval` | both ends shift: loses 476–499, gains 1492–1499 |
| | `earlymodern` (1492–1789) | `earlymodern` | both ends shift: loses 1492–1499, gains 1790–1799 |
| | `modern` (1789–1945) | `industrial` + `earlytwentieth` | splits in two; fringe years 1790–1799 → `earlymodern`, 1945–1949 stay `earlytwentieth` |
| | `contemporary` (1945–now) | `postwar` + `contemporary` | splits in two; 1945–1949 belongs to `earlytwentieth` |
| factLock 7-bucket (E12) | `BCE` | `ancient` (partial) | bucket name dropped entirely — signed years only |
| | `0-999` | spans `ancient`+`medieval` | pipeline KPI re-buckets mechanically via canonical `eraForYear` |
| | `1000-1499` | `medieval` (partial) | 500–999 of legacy `0-999` also → `medieval` |
| | `1500-1799` | `earlymodern` | exact |
| | `1800-1899` | `industrial` | exact |
| | `1900-1949` | `earlytwentieth` | exact |
| | `1950+` | `postwar`+`contemporary` | splits at 1990 |
| benchmark 6-strata (E13) | `pre_1500` | `ancient`+`medieval` | closest existing system — canonical = benchmark with pre-1500 split at 500 |
| | `1500_1799` / `1800_1899` / `1900_1949` / `1950_1989` / `1990_plus` | `earlymodern` / `industrial` / `earlytwentieth` / `postwar` / `contemporary` | exact |
| regions R1/R6 | continent display names | 1:1 via `continentIdForDisplayName` | |
| regions R2/R3 chips | `oceania_antarctica` | grouping {`oceania`,`antarctica`} | chip count is a product choice, not vocabulary |
| stray test id (E14) | `prehistoric` | **no mapping — invalid** | test seed must be corrected to canonical ids |

### 1.4 Migration path per consumer

Ordered by risk, lowest first. No consumer migration happens before the owner module + tests exist (§5 B1).

1. **`pipelineQueries.ts` / benchmark docs (non-protected, internal):** re-bucket reporting through canonical `eraForYear`. Pure read-path change; no gameplay effect. factLock's `eraForYear` keeps its own name for gate logic or re-exports the canonical one — the two uses (sitelink thresholds vs. display) must not silently merge without checking `RELAXED_SITELINK_ERAS` semantics (`factLock.ts:55-60`).
2. **`journeyRules.ts` (non-protected):** `journeyStageEraKey` currently *mirrors* E4's thresholds (`journeyRules.ts:110-113`). Once E4 can import the canonical module the mirror inverts: journey consumes canonical, and the protected file's local copy is deleted in the protected bundle (step 6).
3. **`practiceSettings.ts` / `PracticeSettingsModal.tsx` (non-protected):** replace local arrays with imports. Persisted localStorage entries (`practice_settings`, `practiceSettings.ts:1`) may contain legacy year ranges — `yearsToEras` re-derives overlapping canonical eras, so no data migration is needed; semantics of old persisted custom ranges are unchanged because the range itself is what is stored.
4. **i18n:** two new era keys needed (`industrial`, `earlytwentieth` — plus `postwar` if the split is adopted in UI) in all 11 locales; guard tests already force completeness across locales (pattern at `src/i18n/ai-notice.guard.test.ts:52-62`).
5. **Prototype pages (E6/E7):** either adopt canonical imports or delete with the prototype surface; lowest priority.
6. **Protected consumers — `LobbySection.tsx` era/region rails, `SessionComplete.tsx` `eraForYear`/`ERA_META`/`REGION_META`, `sessionCore.ts` `validEras`/fallbacks, `getGameState.ts:335` fallback:** one gated protected bundle (§5 B7) swapping copies for imports of the canonical module. Behavior-preserving only if the legacy 5-id storage values are mapped (legacy `modern` → union of `industrial`+`earlytwentieth` for display of *old* sessions) — otherwise old snapshots misrender. KC-009 golden-path gate applies (see §4.5).
7. **Server-side era validation:** `setCompeteEraSelection` (`sessionCore.ts:2568-2572`) currently hardcodes the 5 ids and stores them; `events.ts` draw filtering is continuous-range only. True union filtering (non-contiguous era sets) is a **behavior change in protected draw code** — explicitly out of the first migration wave; see §6 Lolo Q7.
8. **`'prehistoric'` seed drift (E14):** fix the spec seed to canonical ids; add an invariant-test assertion that seeded era ids are in the canonical set.

---

## 2. Clue-type taxonomy

### 2.1 Controlled list

v1 controlled list (extensible only by editing the owner module — same single-ownership rule as §1):

`vehicles`, `clothing`, `architecture`, `signage_typography`, `technology_devices`, `photo_medium`, `landscape_flora`, `uniforms_insignia`, `people_customs`

Rationale per category: these are the visually-checkable cue families a player can learn to spot in a generated image; `photo_medium` (sepia, black-and-white, film grain, color quality) is the single strongest year cue and is currently implicit in clue text. Tags are **multi-label**: one clue may carry several.

### 2.2 Where the tag lives

Facts that constrain the answer:

- Tier-5 clue text lives in `hints.content` as **one comma-separated string per (event, type)** — the schema (`scripts/migrations/019_rebuild_content_schema.sql` lines 80–88: `hints(id, event_id, tier 1-5 CHECK, type IN ('where','when'), content TEXT, metadata JSONB, display_order)`), the server assembly (`src/server/learnEvent.ts:481-503`, comment at 481-485), and the client splitter (`src/core/learnFormat.ts:13-23`, splitting on half-/full-width commas) all agree.
- `hints.metadata` is jsonb, but the learn pipeline already treats it as a pass-through risk: `sanitizeHintMetadata` (`learnEvent.ts:51-75`) whitelists only `km`/`years`. Tags in metadata would not leak to clients through that path, and `hints` rows themselves are service-role-only since `supabase/migrations/20260730045626_restrict_content_rls_to_service_role.sql`.
- Because one row holds *several* clues, row-level tags are too coarse for the learning-path use case (review of weak areas needs per-clue granularity).

**Proposal: child table `hint_clue_tags` — documentation-only DDL sketch (NOT a migration, NOT applied):**

```sql
create table public.hint_clue_tags (
  id           uuid primary key default gen_random_uuid(),
  hint_id      uuid not null references public.hints(id) on delete cascade,
  clue_index   smallint not null,              -- position inside splitClueList(hints.content)
  tag          text not null,                  -- controlled list; validated in code + CHECK
  confidence   smallint,                       -- tagger self-report 0-100, informational only
  tagger_model text not null,                  -- openrouter slug that produced the tag
  content_hash text not null,                  -- sha256 of hints.content at tagging time
  tagged_at    timestamptz not null default now(),
  unique (hint_id, clue_index, tag, tagger_model)
);
alter table public.hint_clue_tags enable row level security;   -- service-role only, zero public policies
```

`content_hash` exists because `clue_index` is positional: if a hint row is regenerated, stale tags are detectable and must be re-derived. A `CHECK (tag IN (...))` duplicates the controlled list in the DB deliberately — same defense-in-depth pattern as the tier/type CHECKs in `019_rebuild_content_schema.sql`.

### 2.3 How free models tag the existing tier-5 clue text

Fleet facts: the OpenRouter catalog snapshot marks `is_free` (`src/core/openrouterCatalog.ts:236` — `:free` slug suffix or zero pricing; migration `supabase/migrations/20261026130609_openrouter_catalog.sql`); fleet eligibility already classifies **free text models as auditors regardless of admin flags** (`src/core/aiEligibility.ts:19-20`) and free+vision models as players (`aiEligibility.ts:13-15`); rate budgets exist (`DEFAULT_RATE_SETTINGS.freeRpdFleet`, consumed at `scripts/ai-players/audit-run.ts:478-480` and `daily-autoplay.ts:1104`). Tagging is a text-only task → the free **text** auditor pool is the labor supply, zero marginal cost.

Pipeline (new `scripts/clues/tag-clues.ts`, dry-run by default — same operational pattern as `scripts/generation/harvest-wikidata.ts:11-14`):

1. Read tier-5 rows (`type IN ('when','where')`) for validated, non-retired events; split content with the *same* `splitClueList` logic (`learnFormat.ts:13-23`) so indexes match client rendering.
2. Prompt each clue **blind** — clue text only, no event title/year. The tag must describe what visual/content cue the clue invokes, and giving the answer away both biases tags and leaks facts into prompt logs. Strict JSON output: `{ "tags": [...] }` from the controlled list, else reject-and-repair once.
3. **Two independent free models tag every clue**; agreement → accept; disagreement → a third free model adjudicates. Inter-model agreement rate is the primary quality signal because there is no ground truth — exactly the honesty posture the repo already applies to `ai_hint_reviews` (`pipelineRegistry.ts:384-407`: "inform prioritization rather than proving correctness").
4. Writes only with explicit `--write` into `hint_clue_tags`; every row carries `tagger_model` and `content_hash` for audit/redo.

### 2.4 Sampling protocol with error-rate threshold

- **Sample:** stratified random 120 tagged clues per tagging model (stratify by tag so rare tags like `uniforms_insignia` are measured), reviewed by a Devin worker reading the clue text. A tag is "wrong" if the clue plainly does not invoke that cue family.
- **Thresholds (recommended defaults — CTO-confirmable):** accept a model's output at **error rate ≤ 5%**; 5–10% → prompt iteration and re-sample; > 10% → drop the model from the tagger roster. Inter-model raw agreement below 70% on a tag family → that family's definition is ambiguous; tighten the taxonomy definition before scaling.
- **Ongoing:** re-sample 60 clues per model after any prompt change; weekly drift sample of 60 random already-accepted tags. Error rates feed the admin pipeline KPI pattern (`pipelineQueries.ts` runner shape) rather than a new dashboard.
- **Cost honesty:** a clue can legitimately carry zero tags ("not applicable" is a valid tagging outcome — record nothing); never force a label.

---

## 3. `event_lessons` design

### 3.1 What a lesson is

Short AI-generated teaching content attached to one event: what happened, why it matters, and — the actual learning-path payload — *how a player could have found the year and the place from the image and clues*. It surfaces post-round inside the existing Learn modal, whose current content contract is fixed section order What-happened / How-to-find-the-year / How-to-find-the-location / Related (`src/core/learnTypes.ts:191-233`) fed by `hints.content` tier rows (`src/server/learnEvent.ts:481-521`). Lessons extend this surface rather than replacing it; the generation never invents facts — see 3.5.

### 3.2 Schema — documentation only, NOT applied, NOT placed in `supabase/migrations/`

```sql
-- ============================================================
-- DOCUMENTATION-ONLY migration sketch for event_lessons (v1).
-- NOT applied anywhere. NOT a file in supabase/migrations/.
-- If ever promoted, the filename follows the repo timestamp convention.
-- ============================================================

create table public.event_lessons (
  id                   uuid primary key default gen_random_uuid(),
  event_id             uuid not null references public.events(id) on delete cascade,
  -- Canonical English content. Translations live in event_lesson_translations,
  -- mirroring 024_add_translation_tables.sql.
  title                text not null,
  body                 text not null,             -- what happened + why it matters
  year_explanation     text,                      -- how the year could be found
  place_explanation    text,                      -- how the place could be found
  clue_tags            text[] not null default '{}',  -- subset of the §2 controlled list
  era                  text not null,             -- canonical era id, denormalized for path queries
  -- Provenance + honesty
  source_fact_check_id bigint references public.event_fact_checks(id) on delete set null,
  source_hash          text not null,   -- sha256 over generation inputs (event row + fact-check rows)
  generator_model      text not null,   -- openrouter slug, must be catalog is_free at write time
  generation_run_id    text not null,   -- batch id for sampling/rollback cohorts
  status               text not null default 'draft'
                       check (status in ('draft','published','retired')),
  published_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- one canonical English lesson per event (v1)
create unique index event_lessons_event_key on public.event_lessons (event_id);
-- learning-path queries: published lessons by era
create index event_lessons_era_published_idx
  on public.event_lessons (era) where status = 'published';
create index event_lessons_status_idx on public.event_lessons (status);

create table public.event_lesson_translations (
  id               uuid primary key default gen_random_uuid(),
  lesson_id        uuid not null references public.event_lessons(id) on delete cascade,
  language_code    text not null check (language_code ~ '^[a-z]{2}$'),
  title            text,
  body             text,
  year_explanation text,
  place_explanation text,
  source_hash      text not null,  -- same semantics as translation_source_hash: sha256 of the English source fields
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (lesson_id, language_code)
);

alter table public.event_lessons enable row level security;
alter table public.event_lesson_translations enable row level security;

-- Public read of PUBLISHED rows only (product decision per CTO prompt);
-- pattern mirrors the journey table policies in
-- supabase/migrations/20260811000001_create_journey_tables.sql and the
-- service-role content restriction in
-- supabase/migrations/20260730045626_restrict_content_rls_to_service_role.sql.
create policy event_lessons_read_published
  on public.event_lessons for select to anon, authenticated
  using (status = 'published');
create policy event_lessons_service_role
  on public.event_lessons for select to service_role using (true);

create policy event_lesson_translations_read_published
  on public.event_lesson_translations for select to anon, authenticated
  using (exists (
    select 1 from public.event_lessons l
    where l.id = lesson_id and l.status = 'published'
  ));
create policy event_lesson_translations_service_role
  on public.event_lesson_translations for select to service_role using (true);

-- No INSERT/UPDATE/DELETE policies for anon/authenticated: writes are
-- service-role only, exactly the journey_tables posture
-- (20260811000001_create_journey_tables.sql lines 109-111).
```

**Rollback SQL — documentation only:**

```sql
drop policy if exists event_lesson_translations_read_published on public.event_lesson_translations;
drop policy if exists event_lesson_translations_service_role   on public.event_lesson_translations;
drop policy if exists event_lessons_read_published             on public.event_lessons;
drop policy if exists event_lessons_service_role               on public.event_lessons;
drop table if exists public.event_lesson_translations;
drop table if exists public.event_lessons;
```

Rollback notes: both tables are leaf tables — nothing else references them (the FK direction is lessons → events/fact_checks), so dropping is safe and non-destructive to gameplay data. The only irrecoverable loss in a rollback is generated lesson text itself, which is regenerable. Operational caveat: `.github/workflows/supabase-migrations.yml` is manual-only and carries a warning that prod migration history is out of sync — real application would go through the Supabase-connector path with a prod-recorded version name, **not** the workflow (UNVERIFIED operational detail — CTO Q8).

### 3.3 RLS reasoning

Public read of published rows is the CTO-instructed posture. The tension to be honest about: `events/locations/hints` are service-role-only precisely because direct reads leak answers (`20260730045626_restrict_content_rls_to_service_role.sql` header). A published lesson **is** answer-shaped content about an event, so the public lesson catalog is effectively a browseable answer key for any event that has one. That is acceptable if lessons only ever exist for post-round review (a deliberate product exposure), but it kills any future "lesson library" as a surprise-preserving surface unless browsing is the intent — see §6 Lolo Q3. Draft rows stay invisible to public roles under the policy above.

### 3.4 The reliability gate — ONE config constant

`src/core/eventReliability.ts:24` already defines `RELIABILITY_PLAY_MIN = 95`, the deterministic play gate (scoring rules at `eventReliability.ts:74-98`; the registry confirms it is the single rule, `pipelineRegistry.ts:248-272`).

Proposal: the lesson pipeline references **one constant** — `EVENT_LESSONS_MIN_RELIABILITY` in the lesson owner module, initialized as an alias of `RELIABILITY_PLAY_MIN` (95) — and nothing else in the lesson codebase may compare against a numeric literal. Until the all-true cutover it stays 95: a lesson may be *generated* only for an event whose latest `event_reliability` verdict scores ≥ the constant (view definition in `supabase/migrations/20261124120000_event_review_queue.sql` — distinct-on latest per event). After the all-true cutover every in-play event is TRUE-verified by definition, the gate stops excluding anything, and the constant is re-evaluated or deleted in that one place.

**What waits for the all-true cutover:** (a) universal lesson coverage — before the cutover, coverage is capped at the ≥95 pool whose size is UNVERIFIED (CTO Q2); (b) any weak-area review feature that assumes *every played event* has a lesson; (c) removal of the gate check itself. Nothing else: generation, schema, surfacing, and the Journey era path all proceed on the ≥95 subset now.

### 3.5 Generation plan — free models only, no hallucinated facts

Inputs the generator may use, and nothing else:

1. The event row (`title`, `description`, `event_year`, `category`, `theme` — schema in `019_rebuild_content_schema.sql` lines 30–42) and its location row (`display_name`, `country`, `continent`).
2. The event's `event_fact_checks` rows — concretely the `sources` jsonb (domains **with quotes**, enforced upstream by `scripts/factcheck/review-cli.ts` validation; schema columns in `20261124120000_event_review_queue.sql`: `verdict/title_ok/year_ok/place_ok/n_sources/sources/corrected/reliability`), latest per event through `event_reliability`.
3. The event's tier-5 clue text for the how-to-find-it sections (`hints.content`, §2.2).

Rules:

- **The generator may only restate** what those inputs support. Any factual claim not traceable to the event row or a quoted fact-check source is a hallucination by definition here — the same bounded-input posture as the generation track's narrator, which "receives Wikipedia extracts and is not allowed to invent the locked year or place" (`pipelineRegistry.ts:172-178`).
- **Free models only**: text models that are `is_free` in the OpenRouter catalog snapshot (`openrouterCatalog.ts:236`), the same labor pool as §2.3; cost per lesson ≈ $0, throughput bounded by the free fleet budgets (`DEFAULT_RATE_SETTINGS.freeRpdFleet`).
- **English first.** French arrives through the *existing* translation path: a per-language child table with `source_hash`, hash-verified in SQL at read time, silent per-entity fallback to English — exactly the pattern of `src/server/contentTranslations.ts:1-19` and `024_add_translation_tables.sql` + `supabase/migrations/20261112100000_translation_source_hash.sql`. The lesson overlay must reuse `overlayText`/`overlayNullableText` semantics (`contentTranslations.ts:169-184`): a missing/blank translated field serves English and the overlay never adds content English did not expose. Note the registry's warning that new-content translation is "planned rather than implemented" (`pipelineRegistry.ts:509-512`) — the lesson translator is new tooling that follows the existing storage/verification pattern; which existing tool wrote the 1,159 legacy French rows is UNVERIFIED (CTO Q6).
- **Validation that rejects contradicting lessons** (mechanical, before any row leaves `draft`):
  1. Every 3–4 digit year-like number in the lesson must equal `event_year` or a year explicitly present in a fact-check quote; anything else → reject.
  2. The event's year and place display name must each appear (or be clearly entailed) — a lesson that teaches the wrong event is worse than none.
  3. Negation-window check: a correct year appearing only inside a negated/incorrectness context ("not in 1945") fails — cheap heuristic, errs toward rejection.
  4. Required-structure check: title non-empty, body within length bounds, year/place explanations present.
  5. Rejection is silent-drop with a `generation_run_id` audit trail — same never-ship-broken-content posture as the journey draw ("never silently short the round count", `journeyCore.ts:129-131`).
- **Sampling and review:** per generation run, stratified sample of 25 lessons per model reviewed against the event row + sources; publish wave only if factual error rate ≤ 4% and contradiction rate (mechanical validator false-negatives) = 0. Published lessons carry the generation cohort id so a bad cohort can be mass-retired (`status='retired'`) without a migration. Player-visible copy must reuse the AI-generated notice pattern — the `aiNotice` i18n group (`src/i18n/en.json:2064-2072`, all 11 locales, honesty guard `src/i18n/ai-notice.guard.test.ts:26-76`) and `AiContentNotice` component (`src/components/AiContentNotice.tsx:13-32`) — a lesson footer line linking "How we work", never any phrasing matching the guard's false-claim regex.
- **Surfacing path:** inside the existing post-round Learn modal (`src/components/learn/EventLearnModal.tsx` — not a protected file; it is already rendered inside protected `SessionComplete.tsx:1317-1325` as a self-contained modal, so the lesson section can ship **without touching protected files**), plus re-read access from weak-area review once §4 exists. The modal's existing access gates (finished-round verification, `learnEvent.ts:5-15`) apply to in-game surfacing regardless of the public-read RLS posture.

---

## 4. Journey as an era path

### 4.1 What exists today (all verified)

- **Draw:** stage N draws `journeyRoundCount(N)` events with `event_year >= currentYear − N*40`, inclusive lower bound, current year computed live (`src/server/journeyCore.ts:122-131,229-231`; single-source constants `src/core/journeyRules.ts:22,61-73`). There is no upper bound besides the present — so **from stage 3 the window already reaches ~1906 or earlier**, and every later stage draws nearly the same pool. This is a recency ladder, not a curriculum: no era progression exists.
- **Rounds/timer:** 5 rounds through stage 40, +1 per 12 stages, cap 10 (`journeyRules.ts:17-20,47-59`); timer 300s → 30s flat from stage 50 (`journeyRules.ts:7-9,32-39`).
- **Gate:** `min_accuracy_pct` per row, re-derived by migration `supabase/migrations/20261022060000_journey_gate_curve_40_90.sql` to `ROUND(40 + 50 × (N−1)/99, 1)` — linear 40.0% → 90.0% across all 100 stages.
- **Badges:** gold at exactly 100, silver ≥95, bronze ≥90, completion ≥ `min_accuracy_pct`, else null (`src/server/journeyCore.ts:446-455`). Accuracy = average of per-round `(location_score+time_score)/2` (`journeyCore.ts:465-467`); XP = sum of `round_results.score` (`journeyCore.ts:468-472`). Below-threshold attempts are non-punitive (`journeyCore.ts:476-479`) — already aligned with the no-hearts/no-XP-loss constraint.
- **Unlock/guests:** linear, stage N needs N−1 `completed` (`journeyCore.ts:119-121`); stage 1 open to anonymous guests, stage ≥2 requires permanent account (`journeyCore.ts:195-198`), mirrored client-side in `src/app/journey/page.tsx:501-504` and `src/components/home/JourneyCard.tsx:181-186`.
- **Stage metadata dead:** `journey_stages` has `title/theme/learning_objective/difficulty_rating` columns (`supabase/migrations/20260811000001_create_journey_tables.sql` lines 20–32) but gameplay never reads them; `status` is unread since HJ-BUILD-REMOVELIVEGATE-008 (`journeyCore.ts:117-118`); all 100 rows are `'draft'` with NULL titles [CTO-input; consistent with both expand migrations inserting `'draft'` rows with no title — `20260924000001_expand_journey_stages_to_100.sql`]. `journey_stage_events` is no longer read at play time (spec divergence documented in `docs/HISTORIANS_JOURNEY_SPEC.md` §0 item 2's own superseded note).
- **No-repeat:** per-player horizon of the last 100 journey rounds with starved-pool fallback to repeats (`journeyCore.ts:77-85,127-130`).

### 4.2 The redesign

**Core change: replace the recency window with per-stage era windows.** Each stage number maps deterministically to one canonical era (§1.2); the draw becomes `era.yearMin <= event_year < era.yearMax` (open bounds clamped to playable range) instead of `event_year >= currentYear − N*40`. Implementation shape:

- `src/core/journeyRules.ts` (not protected): `journeyMinEventYear`/`journeyMaxEventAgeYears` recency helpers are replaced by `journeyStageEra(stageNumber) → EraId` plus era-range lookup imported from the canonical module. `JOURNEY_RECENCY_YEARS_PER_STAGE` (`journeyRules.ts:22`) is deleted, not mirrored — no dual logic.
- `src/server/journeyCore.ts` (not protected): the draw call at `journeyCore.ts:229-267` passes both `minYear` and `maxYear` of the stage's era instead of `minYear` only. Everything downstream (session creation, playthrough insert, completion) is untouched.
- `journeyStageEraKey` (`journeyRules.ts:114-124`) stops deriving era from the recency window and returns the stage's assigned era key directly; display call sites (`src/app/journey/page.tsx:479-496`, `src/components/home/JourneyCard.tsx:160-165`) keep their shape.
- **Stage allocation (recommended default, backward-from-present):** contemporary 1–23, postwar 24–45, earlytwentieth 46–67, industrial 68–82, earlymodern 83–92, medieval 93–97, ancient 98–100. Rationale: stage counts are monotone in content depth (23/22/22/15/10/5/3 stages for pools of 243/344/391/78/54/35/15), early stages stay in the dense, visually familiar eras, and the thin eras become the *endgame* — which is honest to the catalog and gives the generation pipeline time to thicken them. Direction is a product call — §6 Lolo Q2.
- **journey_stages usage:** the dead columns become the curation surface: `theme` = canonical era id, `title`/`learning_objective` = display copy, backfilled by a data-only UPDATE migration keyed on `stage_number`. `min_accuracy_pct` curve unchanged; `status` stays unread (removing it is a separate teardown decision, not this plan).
- **Gate curve:** unchanged (40→90 linear). The curve already encodes rising strictness; era difficulty no longer needs the recency mechanic to create progression.
- **Guest rules:** unchanged — stage 1 open, stage ≥2 permanent account. Conversion funnel is orthogonal to era structure.

### 4.3 Does `journey_player_progress` survive without a migration?

**Yes — structurally.** Progress rows key on `stage_id` UUID with `UNIQUE(player_id, stage_id)` (`20260811000001_create_journey_tables.sql` lines 50–63); nothing in the redesign rebuilds `journey_stages` or re-keys rows. The 100 stage rows and their ids persist; only what each stage *draws* changes. No structural migration is required for progress survival.

The honest caveat: **meaning** migration, not data migration. A player who completed stage 40 under the recency ladder has "completed stage 40" under a different content definition. Because stages are numbered positions either way, unlock chains stay coherent; the one-time discontinuity is that a mid-path player's next stage may jump to an era they never chose. Options: (a) accept and communicate in release notes — recommended; (b) reset all journey progress — destructive, requires explicit product sign-off, **not** recommended; (c) dual-run old/new meaning per player — violates the repo's no-dual-logic discipline. See §6 Lolo Q4.

### 4.4 What thin pre-1900 content does to the path

Blunt arithmetic on the CTO distribution: `ancient` has 15 events. A 5-round stage in that era with the 100-round no-repeat horizon exhausts the entire era in 3 playthroughs; the starved-pool fallback (`journeyCore.ts:127-130`) then silently re-serves the same events. `medieval` (35) and `earlymodern` (54) are barely better: 7 and 10 playthroughs to full repetition. Consequences the design must accept or mitigate:

1. **Repetition is guaranteed in pre-1500 endgame stages** — the no-repeat horizon effectively degrades to "rotate the whole era". For a *learning* product this is arguably a feature (spaced repetition of the same events reinforces them), but it must be a deliberate posture, not an accident — §6 Lolo Q6.
2. **Draw failure risk:** `journeyCore.ts` throws rather than shorts the round count (`journeyCore.ts:129-131`); era pools must satisfy `pool >= journeyRoundCount(N)` after reliability gating. If the playable pool is further restricted to reliability ≥ 95 events in future, pre-1500 eras may fail the minimum entirely — era-pool sizing must be re-verified against the reliability-gated distribution (UNVERIFIED — CTO Q2) before the era path ships, or thin-era stages get a reduced round count.
3. The mitigation that does **not** work: silently widening era windows back into recency windows — that recreates the non-curriculum this plan removes. The real fix is content generation in thin eras (the Wikidata harvest track already stratifies by era for exactly this reason — `factLock.ts:44-60` era-quota sitelink relaxation exists only for BCE/0-999/1000-1499, i.e. the pipeline already knows pre-1500 is scarce).

### 4.5 Protected touchpoints and their gates

Protected files are listed in `scripts/dev/protected-files.txt:1-15`; the golden-path trigger manifest is `scripts/dev/sync-compete-protected-files.txt:2-24`; the gate itself is documented at `docs/KNOWN_CONSTRAINTS.md:174-204` (KC-009: husky pre-push runs the two-context sync-compete golden-path spec `scripts/test/playwright/specs/sync-compete-golden-path.spec.ts`, must fail loudly if the dev stack is down, spec must not be weakened).

| Touchpoint | Protected? | What the era path needs from it | Gate |
|---|---|---|---|
| `src/server/journeyCore.ts` | no | era-window draw replacing recency draw | normal CI (typecheck, vitest, invariants — `.github/workflows/ci-golden-path.yml` jobs) + targeted journey tests |
| `src/core/journeyRules.ts` | no | stage→era mapping, delete recency helpers | same |
| `src/app/journey/page.tsx` | no | stage cards read era directly (`page.tsx:118-131` reads `journey_stages` including title/theme already; era key usage at 479-496) | same |
| `src/components/home/JourneyCard.tsx` | no | next-stage era label (152-165) | same |
| `src/components/compete/SessionComplete.tsx` | **yes** (`src/components/compete/**`) | (a) local `eraForYear`/`ERA_META` at 484-500 must import the canonical module or the breakdown mislabels re-bucketed eras; (b) `JourneyResultActions` reads `journey_stages` at 1361-1365 for next-stage start — unchanged structurally, but any label shown there must come from canonical data | **KC-009 smoke + two-context golden path, plan-then-wait**: a separately-prompted protected bundle whose push must pass the pre-push golden-path spec and the manual two-browser smoke; this plan only specifies it |
| `src/server/sessionCore.ts` / `src/server/getGameState.ts` | **yes** | only if union era filtering or fallback-list updates touch them (§1.4 step 6/7) | same KC-009 gate |
| `partykit/server.ts` | **yes** | untouched — journey is practice-shaped, no realtime (`docs/HISTORIANS_JOURNEY_SPEC.md` §0 item 1) | n/a |

"journey sessions are mode='practice' and reuse that page unchanged" (`journeyCore.ts:89-92`) — the practice play page and `src/app/journey/_components/journeyComplete.ts` completion flow need no changes; completion is era-agnostic arithmetic.

---

## 5. Bundles

Ordered; each is dispatchable as its own prompt. Sizes: S < 1 day, M 1–2 days, L multi-day. "Migration yes" means the bundle carries a real migration file — all migrations are applied through the sanctioned ops path, never by the coder in a planning task.

| # | Bundle | Files touched (main ones) | Protected | Migration | Test / regression check | Size | Depends on |
|---|---|---|---|---|---|---|---|
| B1 | Canonical era/region vocabulary module | `src/core/eraRegionVocabulary.ts` (new), `src/core/eraRegionVocabulary.test.ts` (new) | no | no | vitest unit tests: boundary years incl. negative years, total function, display-name mapping; invariants | S | — |
| B2 | Non-protected consumer migration | `src/core/journeyRules.ts`, `src/components/practice/practiceSettings.ts`, `src/components/practice/PracticeSettingsModal.tsx`, `src/app/admin/dashboard/pipeline/pipelineQueries.ts`, prototype pages, `scripts/test/playwright/specs/daily-golden-path.spec.ts` (`prehistoric` fix), i18n files ×11 (2 new era keys) | no | no | vitest + i18n guard suites; typecheck; invariants; verify era labels render identically for unchanged eras | M | B1 |
| B3 | Clue-type taxonomy + tagging pipeline (dark) | `src/core/clueTaxonomy.ts` (new), `scripts/clues/tag-clues.ts` (new), sampling report harness | no | **yes** — `hint_clue_tags` DDL (§2.2) | dry-run proof on N events; sampling protocol executed on ≥2 free models with error rates reported; zero runtime consumers | M | — |
| B4 | `event_lessons` schema + generation pipeline (dark) | migration file per §3.2; `src/core/eventLessons.ts` (owner module incl. `EVENT_LESSONS_MIN_RELIABILITY`); `scripts/lessons/generate-lessons.ts`; mechanical validator + tests | no | **yes** — `event_lessons` + `event_lesson_translations` | validator unit tests incl. contradiction rejection; generation dry-run on reliability≥95 sample; nothing surfaces in UI | L | — (B1 helpful for era denormalization) |
| B5 | Lesson surfacing in Learn modal | `src/server/learnEvent.ts` (lesson payload addition), `src/core/learnTypes.ts`, `src/components/learn/EventLearnModal.tsx`, i18n ×11, AI-notice reuse | no — *provided* the modal remains self-contained inside `SessionComplete.tsx:1317-1325` | no | existing learn-gate tests (`learnEventDebrief.test.ts` pattern); unauthenticated/unfinished-round 403/401 probes; per-locale key completeness | M | B4 |
| B6 | Journey era path | `src/core/journeyRules.ts`, `src/server/journeyCore.ts`, `src/app/journey/page.tsx`, `src/components/home/JourneyCard.tsx`, tests | no | **yes** — data-only UPDATE backfilling `journey_stages.theme/title/learning_objective` (or pure-code mapping alternative — decide at dispatch) | journey unit tests on stage→era windows; scripted start/complete playthrough per era band; regression: existing progress rows still unlock correctly | L | B1, B2 |
| B7 | Protected vocabulary + journey touchpoints | `src/components/compete/SessionComplete.tsx` (era/region meta imports), `src/components/compete/LobbySection.tsx` (rail constants import), `src/server/sessionCore.ts` + `src/server/getGameState.ts` fallback lists | **yes** | no | **KC-009 pre-push golden-path spec pass + manual two-browser smoke (plan-then-wait — separate gated prompt)**, plus legacy-value mapping tests for old `selected_eras` | S (gated) | B1, B2, B6 |
| B8 | French lessons + weak-area review v1 | lesson translation writer (follows `contentTranslations.ts` hash pattern), review surface reading `hint_clue_tags` + `event_lessons` | no | no | hash-staleness fallback tests (stale translation → English, per `contentTranslations.ts:9-12`); sampling re-check of translated lessons | M | B3, B4, B5 |

Explicitly **not** bundled here (separate future decisions): union era filtering in draw code (behavior change in protected draw path, §1.4 step 7); `journey_stage_events`/`journey_stages.status` teardown; expanding the lobby rail to 7 era chips (product decision first — §6 Lolo Q5).

---

## 6. Questions

### Questions for Lolo (product) — recommended default in **bold**

1. **Era boundaries:** adopt round-century boundaries (500/1500/1800/1900/1950/1990, 7 eras) over the current eventful ones (476/1492/1789/1945, 5 eras)? **Yes** — they match the benchmark stratification already in the repo and are teachable; the migration cost is one mapping table.
2. **Journey direction:** backward-from-present (contemporary first, ancient as endgame) or chronological? **Backward-from-present** — matches content density and current player habit; ancient becomes the prestige endgame instead of a starvation zone at the start.
3. **Lesson visibility:** should the published lesson catalog be openly browseable (public RLS read means it *can* be), or should UI only surface lessons post-round / in review? **Post-round + weak-area review only; the public read is accepted as an API posture but no browse UI is built in v1.**
4. **Existing journey progress:** keep all progress through the era-path cutover (stage numbers keep meaning, content changes)? **Yes — keep, with release-notes honesty; never silently reset.**
5. **Lobby/practice era rail:** expand to 7 era chips when the canonical vocabulary lands? **Yes** — the rail already scrolls horizontally; `oceania_antarctica` stays one chip (presentation grouping).
6. **Thin-era repetition:** accept that pre-1500 endgame stages repeat the same small event pools (spaced-repetition posture), or pad those stages with cross-era mixed rounds? **Accept repetition; document it as intended; never silently widen era windows.**
7. **Union era filtering:** should selecting non-contiguous eras (e.g. ancient + contemporary) truly exclude the middle eras in draws, or is today's continuous-range collapse acceptable? **Defer — keep continuous-range semantics in v1; union filtering is a protected-draw behavior change with real regression cost.**
8. **Lesson shape:** fixed sections (what happened / how to find the year / how to find the place) vs free-form? **Fixed sections** — they mirror the existing Learn-modal contract (`learnTypes.ts:191-233`) and make mechanical validation possible.

### Questions for CTO (technical / DB facts not verifiable without DB access)

1. The prompt says 1,160 events in play; `pipelineRegistry.ts:117` records 2,108 of 2,183 "in play" at 2026-11-26. Which definition produces 1,160 (reliability-gated? image-constrained?) and is the distribution table in the prompt measured on that same set?
2. What is the event-year distribution of the reliability ≥ 95 subset specifically? Era-path stage sizing and lesson coverage both depend on it; pre-1500 eras may be empty under the gate.
3. Which migration created `sessions.selected_eras`? No file in `supabase/migrations/` or `scripts/migrations/` creates it (grep evidence), yet `sessionCore.ts:109`/`getGameState.ts:269` read it.
4. Do any prod `sessions.selected_eras` rows contain `'prehistoric'` or other non-vocabulary ids (the golden-path spec seeds one — `daily-golden-path.spec.ts:176-183`)? Affects whether legacy-value mapping in B7 must handle junk values.
5. Roughly how many distinct events currently have a latest verdict with reliability ≥ 95, and how many of those have ≥ 2 quoted sources (lesson-generation input quality)?
6. What tooling wrote the existing legacy French translations (1,159 events per `pipelineRegistry.ts:496`)? Is it reusable for `event_lesson_translations`, or is the registry's "not built" note (line 512) the whole truth?
7. Is `protect-main` a required status check in GitHub branch protection, and under what exact check name does it appear? No workflow file in `.github/workflows/` defines it (the six workflows are android-debug-apk, ci-golden-path, daily-ai-autoplay, deploy, secret-scan, supabase-migrations).
8. Confirm the operational path for new content-table migrations given `supabase-migrations.yml` is manual-only with a prod-history-out-of-sync warning: Supabase-connector application with prod-recorded version names — and who runs it?

---

## 7. Risks — blunt

1. **Thin pre-1900 data is the existential risk of the era path.** 15 ancient / 35 medieval / 54 earlymodern events cannot sustain distinct-content playthroughs; if the reliability-gated subset is thinner still (CTO Q2), entire endgame eras may be unplayable at current round counts. The era path shipped before content generation thickens those eras is a repetition machine wearing a curriculum costume. Mitigation: stage counts monotone in pool depth (§4.2), honest spaced-repetition posture, harvest pipeline prioritization — but none of these manufacture events that do not exist.
2. **LLM-written lessons will sometimes be wrong even under grounding rules.** The inputs themselves are only as good as the fact-check ledger; a TRUE verdict is two-or-three-source verification, not truth. Mechanical validation catches year/place *contradictions* — it cannot catch a confidently wrong causal claim, a misleading simplification, or a clue explanation that teaches a spurious pattern. Sampling at ≤ 4% means roughly 1 in 25 published lessons may carry a factual defect even when the process works as designed. The AI-content notice is not decoration; it is the only honest frame.
3. **Spec drift is already the norm, and this plan will drift too.** `HISTORIANS_JOURNEY_SPEC.md` describes an approval-gated curated-stage system that the code no longer implements (approval gate removed, `journey_stage_events` unread, `status` unread, stage titles NULL); `DATABASE_SCHEMA_STATE.md` is documented as stale by the CTO prompt itself; `sessions.selected_eras` exists with no creating migration; the golden-path test seeds an era id no application code recognizes. Every number in this plan is a snapshot of `3ad8815d` — any consumer count, line reference, or migration assumption must be re-verified at dispatch time, and each bundle prompt must re-run the inventory greps rather than trusting this document.
4. **The vocabulary unification touches protected realtime-compete files.** `SessionComplete.tsx` is the same screen compete players see; a mislabeled era or a broken `journey_stages` read there is a production-visible regression in the most protected surface of the repo. The KC-009 gate exists because sync compete has regressed repeatedly (`KNOWN_CONSTRAINTS.md:199-202`). B7 must stay small, gated, and separately prompted — folding it into B2/B6 to "save a PR" is how the golden path breaks.
5. **Boundary remapping changes existing semantics quietly.** Persisted practice settings, old sessions' `selected_eras`, and any player muscle memory around "Modern = 1789–1945" all shift meaning. Old data must be mapped, never reinterpreted raw — a stored `modern` means 1789–1945 forever, and rendering it as `industrial`+`earlytwentieth` is only correct because the mapping says so explicitly.
6. **Public-read lessons are an answer-key leak by design.** Once `event_lessons` published rows are anon-readable, scraping the catalog is trivial and the events' spoiler protection (`20260730045626_restrict_content_rls_to_service_role.sql`) is partially circumvented for exactly the events that have lessons. If cheating/spoilage matters commercially, this posture needs a conscious product decision, not a default (Lolo Q3).
7. **Free-model quality and throughput are unproven for long-form grounded generation.** The fleet uses free text models as auditors today; lesson writing is harder than auditing. Rate budgets (`freeRpdFleet`) cap throughput, free models are deprioritized/discontinued by providers without notice, and the catalog snapshot (`20261026130609_openrouter_catalog.sql`) is the only defense — generation throughput estimates are UNVERIFIED and wave planning should assume weeks, not days.
8. **Positional clue tags rot silently.** `clue_index` indexing into a comma-separated string breaks the day any hint row is regenerated or re-split; `content_hash` detects but does not prevent it. Any future hint-regeneration work must retire/re-derive tags in the same transaction or the taxonomy fills with misaligned rows.
