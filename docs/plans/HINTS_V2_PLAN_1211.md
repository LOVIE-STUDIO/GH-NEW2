# Hints v2 plan — UX-BUILD-HINTLABEL-1211-976

Date: 2026-12-12
Base read: `origin/main` `3ad8815deab7f025aeed4c488c04ae7b0b266b7d`
Status: plan only. No migration in this document is applied or staged under `supabase/migrations`.

## Evidence map

- Tier rates are `{1:30, 2:20, 3:50, 4:40, 5:50}` and XP penalties are 2x those rates in `src/core/hintPenalties.ts:4-16`.
- `applyHintPenalty` divides only the WHEN rate by `getEraScale`; WHERE is clamped but not era-discounted in `src/core/rules.ts:63-79`. `getEraScale` is `sqrt(max(50, referenceYear - eventYear) / 50)` in `src/core/rules.ts:40-47`.
- `evaluateRound` passes both rates into `applyHintPenalty` in `src/core/rules.ts:167-179`; replay recomputes from rates stored in `round_commits` plus `sessions.scoring_reference_year` in `src/server/db.ts:1022-1089`.
- Hint purchases are currently client-local: `handlePurchase` only adds the id to a React `Set`, and closing returns ids plus nominal totals in `src/components/HintModal.tsx:216-229`.
- Active-round hint rows, including `content`, are shipped in the snapshot once the round is reached (`revealContent`) in `src/server/sessionCore.ts:904-927`.
- Shared submit loads hints by id, sums tier rates by axis and caps them, then evaluates in `src/server/sessionCore.ts:3437-3464`; `round_hints` and `round_commits` are inserted in `src/server/sessionCore.ts:3466-3512`. Async repeats this in `src/server/sessionCore.ts:4018-4090`.
- `round_hints` is the live use table (`game_id, player_id, round_index, hint_id`) in `supabase/migrations/028_create_round_hints.sql:4-21`, with uniqueness in `supabase/migrations/025_round_hints_unique_constraint.sql:1-7`.
- `round_commits` is one row per `(game_id, player_id, round_index)` in `supabase/migrations/012_consolidated_multiplayer_baseline.sql:45-59`; per-axis rates were added in `supabase/migrations/039_scoring_reference_year_and_penalty_rates.sql:34-40`.
- `round_hint_usage` exists only in old script `scripts/migrations/003_create_hints_v2.sql:76-92`; it is not the live write target used by `sessionCore`.
- Practice calls `createCompeteSession` with `mode: "practice"` in `src/app/api/practice/create/route.ts:36-44`. Daily inserts `mode='daily'` in `src/server/sessionCore.ts:1830-1928`. Journey also creates `mode='practice'` sessions and links them only through `journey_playthroughs.session_id` in `src/server/journeyCore.ts:4-13` and `src/server/journeyCore.ts:288-376`.
- Practice/daily are solo modes in advancement logic (`src/server/sessionCore.ts:5340-5345`). Sync uses shared `round_events`; async uses per-player `player_round_events` (`supabase/migrations/20260721054200_create_player_round_events.sql:1-4`, `src/server/sessionCore.ts:3868-3945`).
- Existing duplicate submission returns the current snapshot instead of revising: `src/server/sessionCore.ts:3392-3421` and `src/server/sessionCore.ts:3962-3972`.
- Live `hints` rows have tier 1-5, type `where|when`, `content`, `metadata`, and `display_order` in `scripts/migrations/019_rebuild_content_schema.sql:78-90`.
- Tier-5 clues are comma-separated strings (`src/core/learnTypes.ts:191-216`) split by `splitClueList` (`src/core/learnFormat.ts:1-23`). The debrief reads hint usage/rates in `src/server/learnEvent.ts:461-485` and `src/server/learnEvent.ts:701-730`, rendered in `src/components/learn/DebriefSection.tsx:102-160`.
- Tier-5 clues are LLM prose while tiers 1-4 are deterministic, and every playable event currently requires exactly 10 hint rows in `src/core/pipelineRegistry.ts:169-172` and `src/core/pipelineRegistry.ts:466-472`.
- GA4 is the only verified analytics implementation: it renders only after consent in `src/components/Analytics.tsx:20-39`; consent is `unknown|granted|denied` in localStorage in `src/core/consent.ts:18-29` and `src/core/consent.ts:42-61`.
- The service-role-only table pattern is in `supabase/migrations/20261128090000_event_feedback.sql:1-31`.
- Leaderboards exclude test domains `example.com`, `example.local`, `devin.local`, and `test.guess-history.com` in `src/app/api/leaderboard/route.ts:30-35`.
- Profiles have `created_at`, but current new-user detection uses `auth.users.created_at`: `supabase/migrations/025_create_profiles.sql:4-10`, `src/app/home/page.tsx:176-185`, `src/core/identity.ts:200-209`.
- The sync-compete golden-path pre-push gate is `.husky/pre-push:1-13` and `.husky/pre-push:91-125`; it says bypassing it does not replace manual two-browser KC-009 smoke in `.husky/pre-push:177-191`.

## 1. H1 — free first hint in the player's first N games

### Product rule proposed

Recommended default: **N=3**. In each of a signed-in player's first three non-Compete games, the first revealed hint costs 0% accuracy and 0 XP; later hints use normal rates. Whether Journey counts is `UNVERIFIED` because Journey reuses `mode='practice'` (`src/server/journeyCore.ts:4-13`).

### Protected touchpoints

1. `src/server/sessionCore.ts` — must change:
   - grant creation in `createCompeteSession` (`src/server/sessionCore.ts:1471-1553`) for practice rows only;
   - grant creation in `createDailySession` (`src/server/sessionCore.ts:1830-1928`);
   - waiver consumption/aggregation in the shared submit path (`src/server/sessionCore.ts:3437-3512`);
   - async path (`src/server/sessionCore.ts:4018-4090`) only if Compete Relax is later included; H1 should initially exclude it.
2. `src/core/rules.ts` / `applyHintPenalty` (`src/core/rules.ts:63-79`) — recommended no code change. The correct seam is to pass zero aggregated rates for the waived hint; changing `applyHintPenalty` would force it to know per-hint waiver state it currently does not receive.
3. `round_commits` writes — values change, shape need not change: the waived hint contributes zero to stored rates, preserving replay because replay uses those stored rates (`src/server/db.ts:1022-1089`).
4. `round_hints` writes — current rows do not record waiver status (`supabase/migrations/028_create_round_hints.sql:4-21`), so additive audit state is required.
5. `src/server/journeyCore.ts` — only if Journey is included; otherwise eligibility must exclude sessions linked by `journey_playthroughs.session_id` (`src/server/journeyCore.ts:9`).

### Storage design

Recommended additive migration (documentation only):

```sql
create table if not exists public.player_hint_grants (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references auth.users(id) on delete cascade,
  game_id uuid not null references public.sessions(game_id) on delete cascade,
  grant_reason text not null default 'new_player_first_n_games',
  granted_at timestamptz not null default now(),
  consumed_hint_id uuid null references public.hints(id),
  consumed_round_index int null,
  consumed_at timestamptz null,
  constraint player_hint_grants_one_per_game unique (player_id, game_id),
  constraint player_hint_grants_consumed_shape check (
    (consumed_hint_id is null and consumed_round_index is null and consumed_at is null)
    or (consumed_hint_id is not null and consumed_round_index is not null and consumed_at is not null)
  )
);
create index if not exists player_hint_grants_player_open
  on public.player_hint_grants (player_id, granted_at)
  where consumed_at is null;
alter table public.player_hint_grants enable row level security;
revoke all on public.player_hint_grants from anon, authenticated, public;
grant all on public.player_hint_grants to service_role;
```

A grant ledger is preferred over a pure count because concurrent first-game creation/submission otherwise has no explicit serialized state. Session creation and submission are already transactional (`src/server/sessionCore.ts:1534-1553`, `src/server/sessionCore.ts:3437-3512`). During creation, take a transaction-scoped advisory lock keyed by `player_id`, count eligible non-Compete sessions in deterministic order (`sessions.created_at, game_id`; `sessions.created_at` exists in `supabase/migrations/012_consolidated_multiplayer_baseline.sql:10-25`), and insert a grant only when ordinal `<= N`. Whether abandoned games consume one of the N grants is `UNVERIFIED`.

During submission, lock the unconsumed grant for `(player_id, game_id)`, verify the hint belongs to the current event/round, zero that one hint's contribution, mark the grant consumed, and write the normal `round_hints` row. The current lookup loads hints only by ids (`src/server/sessionCore.ts:3437-3441`); waiver validation must add current-event validation at least for waived rows.

Compete exclusion: gate grants/consumption on `sessions.mode IN ('practice','daily')`; Compete modes are `sync` and `async` (`src/server/sessionCore.ts:103`). Because Journey is also practice-shaped, explicitly exclude `journey_playthroughs.session_id` if Lolo excludes Journey.

### Client/UI implication

The modal currently purchases locally (`src/components/HintModal.tsx:216-229`). To show “Free” before reveal, the server snapshot or a small eligibility endpoint must expose `{hasFreeHint: boolean}` for the current player/game only. Compete must not receive this treatment.

### Required gate

H1 touches protected scoring/session flow. It must be plan-then-wait and requires KC-009 manual two-browser smoke plus the two-context golden-path gate. The hook explicitly warns the automated gate does not replace KC-009 (`.husky/pre-push:177-191`).

## 2. H3 — Clue Lens

Concept: a cheap tier that points where to look, for example “Look at: the vehicles”, without revealing the full tier-5 clue list. The debrief explains the clue afterwards.

Current constraints:

- Live schema permits only tiers 1-5 and types `where|when` (`scripts/migrations/019_rebuild_content_schema.sql:78-90`).
- Tier-5 clue text is already a comma-separated list (`src/core/learnTypes.ts:191-216`, `src/core/learnFormat.ts:1-23`).
- No enforceable controlled clue-type list was found. `UNVERIFIED`: generation prompts outside the inspected registry may contain informal categories.
- Exactly 10 hint rows per playable event is the current invariant (`src/core/pipelineRegistry.ts:169-172`, `src/core/pipelineRegistry.ts:466-472`).

Recommended design:

1. Add tier 6 as `clue_lens`; do not renumber existing tiers. Recommended cost 10%, below the current minimum 20% (`src/core/hintPenalties.ts:4-16`), subject to CTO/product approval.
2. Store structured metadata on the row, for example `{ "lensType": "vehicles", "sourceClueIndex": 2 }`, using the existing `metadata jsonb` column (`scripts/migrations/019_rebuild_content_schema.sql:80-88`).
3. Control `lensType` with a closed initial list: `vehicles`, `clothing`, `architecture`, `technology`, `weapons`, `people`, `nature`, `text_or_symbols`. Generation validation and localized UI must share the list.
4. Generate lens rows only from already-approved tier-5 clue strings. Do not let generation invent years/places; the registry already limits LLM output to prose/prompt text after fact lock (`src/core/pipelineRegistry.ts:169-172`).
5. Extend the existing hint/debrief surfaces (`src/server/learnEvent.ts:701-730`, `src/components/learn/DebriefSection.tsx:102-160`) so a used lens explains what it pointed at and how it relates to the full clue list. Do not call clue content verified or human-reviewed unless that is true.

Protected surface: `src/core/hintPenalties.ts` is not protected but is scoring-critical. `src/server/sessionCore.ts` aggregation is generic over tier (`src/server/sessionCore.ts:3444-3452`, `src/server/sessionCore.ts:4025-4033`), so it should need no H3 behavior change beyond regression proof if the shared rate map is extended. Exact generation-worker files are `UNVERIFIED` in this pass and must be inspected before implementation.

## 3. H4 — guess-then-hint

Concept: lock a baseline guess, optionally buy a hint, then revise before final submission. This produces the cleanest hint ROI measurement because baseline and final guesses are both known.

Current blocker: a guess is final at first submit. If a commit exists, sync/async paths return current state rather than revising (`src/server/sessionCore.ts:3392-3421`, `src/server/sessionCore.ts:3962-3972`), and `round_commits` is keyed one row per player/round (`supabase/migrations/012_consolidated_multiplayer_baseline.sql:45-59`).

### Practice and Daily first

1. Client posts `baselineGuess` to a new mode-specific endpoint.
2. Server validates active round, player membership, no final commit, and timer state in the same transactional style as `submitGuess` (`src/server/sessionCore.ts:3328-3428`).
3. Server writes an append-only baseline row in a new table. Do not use `round_commits`, because it means final submission and drives completion (`src/server/sessionCore.ts:3195-3217`).
4. Client opens the modal/reveals a hint. Because purchases are client-local until final submit today (`src/components/HintModal.tsx:216-229`), instrumentation needs a server endpoint to record reveal order.
5. Final submit uses the existing practice/daily endpoints (`src/app/api/practice/[gameId]/guess/route.ts:29-61`, `src/app/api/daily/[gameId]/guess/route.ts:31-54`) with revised guess and hint ids.
6. The final transaction verifies hint reveal occurred after baseline lock. Exact clock source/tolerance is `UNVERIFIED`.

Practice and Daily are solo (`src/server/sessionCore.ts:5340-5345`), so baseline rows cannot trigger premature multiplayer completion.

### Compete Sync and Relax later

Sync completion depends on final commits for active players (`src/server/sessionCore.ts:3195-3217`). Baselines must not count as commits or trigger completion. The exact timer-expiry rule for an unrevised baseline is `UNVERIFIED` and requires CTO ruling.

Async uses per-player round events (`supabase/migrations/20260721054200_create_player_round_events.sql:1-29`) and a separate submit function (`src/server/sessionCore.ts:3868-4045`). Baseline rows must be per-player and must not write shared `round_events`. Relax deadline-expiry behavior is also `UNVERIFIED`.

### Proposed baseline table (documentation only)

```sql
create table if not exists public.round_baseline_guesses (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.sessions(game_id) on delete cascade,
  player_id uuid not null references auth.users(id) on delete cascade,
  round_index int not null,
  year_guess int null,
  location_lat double precision null,
  location_lng double precision null,
  locked_at timestamptz not null default now(),
  superseded_at timestamptz null,
  constraint round_baseline_guesses_shape check (
    year_guess is not null or (location_lat is not null and location_lng is not null)
  ),
  constraint round_baseline_guesses_one_active unique (game_id, player_id, round_index)
);
alter table public.round_baseline_guesses enable row level security;
revoke all on public.round_baseline_guesses from anon, authenticated, public;
grant all on public.round_baseline_guesses to service_role;
```

Product answer needed: one baseline only or every pre-hint revision (`UNVERIFIED`).

## 4. First-party hint funnel instrumentation

Only GA4 is verified today, consent-gated in `src/components/Analytics.tsx:20-39`; consent state is localStorage-backed in `src/core/consent.ts:18-29` and `src/core/consent.ts:42-61`.

Required events: `hint_modal_opened`, `hint_revealed`, `guess_changed_after_hint`, and recommended `final_guess_submitted` for denominator integrity.

Recommended schema (documentation only):

```sql
create table if not exists public.hint_funnel_events (
  id uuid primary key default gen_random_uuid(),
  client_event_id uuid not null,
  game_id uuid not null references public.sessions(game_id) on delete cascade,
  player_id uuid not null references auth.users(id) on delete cascade,
  round_index int not null,
  hint_id uuid null references public.hints(id) on delete set null,
  event_type text not null check (event_type in (
    'hint_modal_opened',
    'hint_revealed',
    'guess_changed_after_hint',
    'final_guess_submitted'
  )),
  hint_tier int null,
  hint_axis text null check (hint_axis is null or hint_axis in ('when','where')),
  cost_label_mode text null check (cost_label_mode is null or cost_label_mode in ('legacy','upto')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint hint_funnel_events_client_id unique (player_id, client_event_id)
);
create index if not exists hint_funnel_events_game_round
  on public.hint_funnel_events (game_id, round_index, player_id, created_at);
create index if not exists hint_funnel_events_type_time
  on public.hint_funnel_events (event_type, created_at);
alter table public.hint_funnel_events enable row level security;
revoke all on public.hint_funnel_events from anon, authenticated, public;
grant all on public.hint_funnel_events to service_role;
```

The service-role-only pattern follows `supabase/migrations/20261128090000_event_feedback.sql:29-31`. Writes should go through an authenticated server API that verifies participant membership; participant-scoped read patterns exist in `supabase/migrations/20260702000000_restrict_rls_to_participants.sql:1-10` and `supabase/migrations/20260702000000_restrict_rls_to_participants.sql:29-35`, but direct client reads are unnecessary for v1.

Consent implication: the existing key is explicitly analytics consent (`src/core/consent.ts:5-22`). Recommended default: no funnel rows when consent is `denied` or `unknown`, except security/anti-abuse logs required for scoring integrity. Whether first-party analytics may be treated as strictly necessary is legal/product `UNVERIFIED`.

Rollback SQL (documentation only):

```sql
drop table if exists public.hint_funnel_events;
drop table if exists public.player_hint_grants;
drop table if exists public.round_baseline_guesses;
```

## 5. Success metric

Primary metric: **hint ROI** — among hint reveals with a usable baseline, the percentage followed by a better final guess.

Recommended “better” definition: final raw accuracy exceeds baseline raw accuracy on the axis targeted by the hint, using the same event/reference year and excluding penalties. Raw accuracy is appropriate because `applyHintPenalty` applies penalties after raw accuracy (`src/core/rules.ts:157-179`). Secondary metric: pre-penalty `(yearAccuracy + locationAccuracy) / 2` improvement.

Do not optimize raw hint usage: free/cheap hints can increase usage while worsening outcomes. Real-player baseline data does not exist yet in verified form. Any future baseline should include only accounts created after public launch and exclude test domains already used by leaderboard filtering (`src/app/api/leaderboard/route.ts:30-35`). Public launch date and exact cutoff are `UNVERIFIED`.

## 6. Ordered implementation bundles

| Order | Bundle | Files likely touched | Protected? | Migration? | Regression check | Dependencies |
|---:|---|---|---|---|---|---|
| 0 | Honest cost labels (this PR) | `src/components/HintModal.tsx`, `src/core/hintCostLabel.ts`, `src/core/hintCostLabel.test.ts`, practice/daily pages, en/fr i18n | No protected file edited; shared Compete component default remains legacy | No | Helper vitest, typecheck, lint, invariants, build, empty Compete diff | None |
| 1 | Hint funnel foundation | new API routes, client emitters in `HintModal`/guess pages, consent consumer, tests | No protected scoring file if additive; `HintModal` is shared so Compete behavior must remain unchanged when disabled | Yes: `hint_funnel_events` | service-role-only SQL proof, consent-denied zero-write test, participant isolation test | Bundle 0 |
| 2 | H1 free first hint, Practice+Daily | `src/server/sessionCore.ts`, creation functions, grant table, snapshot/eligibility type, practice/daily UI | **Yes**: `src/server/sessionCore.ts`; `src/core/rules.ts` regression/read-only | Yes: `player_hint_grants` (+ optional audit columns) | zero-rate replay, concurrency, Compete zero-grant proof, KC-009 + two-context golden path | Bundle 1; product answers on N/Journey |
| 3 | H3 Clue Lens | generation/validation, content schema migration, `src/core/hintPenalties.ts`, labels/i18n, debrief | scoring-rate file high risk; `sessionCore` regression unless semantics diverge | Yes: widen tier constraint + metadata/backfill | revised row-count invariant, closed-list validation, aggregation, debrief rendering | Bundles 1-2 recommended; content-owner decision |
| 4 | H4 Practice+Daily | baseline table/API, practice/daily pages, `src/server/sessionCore.ts` final-submit validation | **Yes**: `src/server/sessionCore.ts` | Yes: `round_baseline_guesses` | baseline not final commit, revision scoring, timer expiry, idempotency | Bundle 1 required for ROI |
| 5 | H4 Compete Sync+Relax | `src/server/sessionCore.ts`, PartyKit/socket touchpoints as designed, compete UI | **Yes**: multiple protected Compete files | Possibly additive only | full KC-009 + two-context golden path, sync early-completion proof, async isolation proof | Always last |

## 7. Questions for Lolo

1. What is N for the first-hint benefit? **Recommended default: 3.**
2. Do Journey playthroughs count toward those N games and receive the free hint? **Recommended default: no**, because Journey reuses practice infrastructure but is a separate progression mode (`src/server/journeyCore.ts:4-13`).
3. Does an abandoned game consume one of the N free-hint grants? **Recommended default: yes**, because issuance at creation is simpler/race-safe.
4. Should first-party hint funnel events require analytics consent? **Recommended default: yes** for product analytics; only security/anti-abuse logs bypass consent.
5. For H4, may the player revise both year and location after one hint, or only the axis purchased? **Recommended default: both**, because the guess is one coupled answer.
6. Should Clue Lens cost 10%? **Recommended default: yes**, below the current minimum 20% tier cost (`src/core/hintPenalties.ts:4-16`).

## Questions for CTO

1. Confirm the H1 seam: zero the waived hint during `sessionCore` aggregation and leave `applyHintPenalty` unchanged (`src/core/rules.ts:63-79`), rather than widening the scoring function signature.
2. Confirm whether grant issuance belongs in session-creation transactions or a database trigger; creation is split across `createCompeteSession`, `createDailySession`, and Journey (`src/server/sessionCore.ts:1471-1553`, `src/server/sessionCore.ts:1830-1928`, `src/server/journeyCore.ts:288-376`).
3. Confirm whether the existing “load hints by id only” query may be tightened to current-event validation as part of H1 or must be separate (`src/server/sessionCore.ts:3437-3441`).
4. Confirm the exact public-launch account cutoff and whether guest/anonymous accounts are excluded from the baseline; guests are excluded from leaderboards but not necessarily analytics (`src/app/api/leaderboard/route.ts:30-35`).
5. Confirm whether Clue Lens is one row per axis (12 total rows/event) or one cross-axis row (11 total rows/event); the current invariant is exactly 10 rows (`src/core/pipelineRegistry.ts:466-472`).
6. Confirm the Sync/Relax timer-expiry rule for an unrevised baseline before any H4 Compete implementation; current duplicate/final semantics are in `src/server/sessionCore.ts:3392-3421` and `src/server/sessionCore.ts:3962-3972`.
