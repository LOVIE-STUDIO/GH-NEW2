"use client";

// ============================================================================
// LANDING-V2 PROTOTYPE — newbie-friendly, animated landing page
// Route: /prototype/landing
//
// Goals:
//   - Must have animation
//   - Use only existing webapp assets + CSS tokens
//   - Easy to understand for a first-time visitor
//   - Explain that images are made with AI
//   - Sell "have fun and learn history"
//
// Uses REAL game components:
//   - WhereCard / WhenCard (mock Berlin Wall data)
//   - ERA_STOCK_IMAGES / REGION_STOCK_IMAGES from @/core/useEraRegionImages
//   - getAccuracyColor from @/core/accuracyColor
//
// No API calls. No real event images. Self-contained prototype.
// ============================================================================

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import WhenCard from "@/components/compete/WhenCard";
import { ERA_STOCK_IMAGES, REGION_STOCK_IMAGES } from "@/core/useEraRegionImages";
import { getAccuracyColor } from "@/core/accuracyColor";
import type { RoundResult } from "@/core/competeTypes";
import type { SessionPlayer } from "@/core/types";
import { toProxiedImageUrl } from "@/lib/imageProxy";
import { YearPicker } from "@/components/YearPicker";
import { ensureGuestSession } from "@/core/guestSession";
import { writeActivePlaythrough } from "@/app/journey/_components/journeyStorage";
import { LanguageDropdown } from "@/components/layout/LanguageDropdown";
import BrandMark from "@/components/brand/BrandMark";
import { AiContentNotice } from "@/components/AiContentNotice";
import { requestConsentReopen } from "@/core/consent";
import { detectCookiesBlocked, mapAuthError } from "@/components/AuthModal";
import HeroLogo from "./HeroLogo";
import styles from "./landing.module.css";
import lbStyles from "@/app/leaderboard/leaderboard.module.css";

const GameMap = dynamic(
  () => import("@/components/GameMap").then((m) => m.GameMap),
  { ssr: false }
);

const WhereCard = dynamic(
  () => import("@/components/compete/WhereCard"),
  { ssr: false }
);

// ── Mock data for WhereCard + WhenCard (Fall of the Berlin Wall, 1989) ──
const CORRECT_LAT = 52.5163;
const CORRECT_LNG = 13.3777;
const CORRECT_YEAR = 1989;
const DEMO_YEAR_END = 1989;
const DEMO_XP = 184;
const DEMO_FLY_TO_BERLIN = { lat: 52.5163, lng: 13.3777, id: 1 };

const MOCK_PLAYERS: SessionPlayer[] = [
  {
    playerId: "p1",
    displayName: "Albert Einstein",
    joinedAt: "2024-01-01T00:00:00Z",
    leftAt: null,
    ready: true,
    isHost: true,
    get avatarUrl() { return AVATAR_PREVIEWS[0].url; },
    hasSubmitted: true,
  },
  {
    playerId: "p2",
    displayName: "Marie Curie",
    joinedAt: "2024-01-01T00:00:00Z",
    leftAt: null,
    ready: true,
    isHost: false,
    get avatarUrl() { return AVATAR_PREVIEWS[1].url; },
    hasSubmitted: true,
  },
  {
    playerId: "p3",
    displayName: "Nelson Mandela",
    joinedAt: "2024-01-01T00:00:00Z",
    leftAt: null,
    ready: true,
    isHost: false,
    get avatarUrl() { return AVATAR_PREVIEWS[2].url; },
    hasSubmitted: true,
  },
];

const MOCK_ROUND_RESULTS: RoundResult[] = [
  {
    playerId: "p1",
    score: 1840,
    rank: 1,
    accuracy: 92,
    locationScore: 96,
    didSubmit: true,
    guessYear: 1991,
    guessLat: 52.45,
    guessLng: 13.38,
    timeScore: 88,
    badges: [{ dimension: "location", tier: "gold", accuracy: 96 }],
    nearMisses: [],
    cumulativeScore: 1840,
    cumulativeAccuracy: 92,
  },
  {
    playerId: "p2",
    score: 1980,
    rank: 0,
    accuracy: 99,
    locationScore: 100,
    didSubmit: true,
    guessYear: 1989,
    guessLat: 52.52,
    guessLng: 13.40,
    timeScore: 98,
    badges: [{ dimension: "combo", tier: "gold", accuracy: 99 }],
    nearMisses: [],
    cumulativeScore: 1980,
    cumulativeAccuracy: 99,
  },
  {
    playerId: "p3",
    score: 1210,
    rank: 0,
    accuracy: 71,
    locationScore: 64,
    didSubmit: true,
    guessYear: 1978,
    guessLat: 52.40,
    guessLng: 13.10,
    timeScore: 78,
    badges: [],
    nearMisses: [],
    cumulativeScore: 1210,
    cumulativeAccuracy: 71,
  },
];

const MY_PLAYER_ID = "p1";
const MY_DISTANCE_KM = 42;

const HERO_IMAGES = [
  { src: "/prototype/landing/hero/hero-1.webp", label: "Hero 1" },
  { src: "/prototype/landing/hero/hero-2.webp", label: "Hero 2" },
  { src: "/prototype/landing/hero/hero-3.webp", label: "Hero 3" },
  { src: "/prototype/landing/hero/hero-5.webp", label: "Hero 5" },
  { src: "/prototype/landing/hero/hero-7.webp", label: "Hero 7" },
];

const PIPELINE = [
  { label: "Real event", desc: "A documented moment in history." },
  { label: "Research", desc: "Historians gather sources and facts." },
  { label: "AI paints", desc: "An AI creates the scene from the research." },
  { label: "Cross-check", desc: "Automated checks, still rolling out." },
];

const FUN_BADGES = [
  { src: "/badges/year_gold.webp", label: "Year" },
  { src: "/badges/location_gold.webp", label: "Location" },
  { src: "/badges/combo_gold.webp", label: "Combo" },
];

const RANK_PREVIEWS = [
  { key: "wanderer", title: "Wanderer" },
  { key: "pathfinder", title: "Pathfinder" },
  { key: "trailblazer", title: "Trailblazer" },
  { key: "cartographer", title: "Cartographer" },
  { key: "explorer", title: "Explorer" },
];

const AVATAR_PREVIEWS = [
  {
    key: "einstein",
    name: "Albert Einstein",
    description: "Developed the theory of relativity",
    born: "Born: 1879-03-14, Ulm, Germany",
    died: "Died: 1955-04-18, Princeton, USA",
    url: "https://firebasestorage.googleapis.com/v0/b/historify-ai.firebasestorage.app/o/avatars%2F0d19257e-9a2a-4553-93d7-1edf70327c68_AlbertEinstein.jpg?alt=media&token=d008d166-da67-423f-9281-9ec2e7f6aef0",
  },
  {
    key: "curie",
    name: "Marie Curie",
    description: "Pioneer in radioactivity; first person to win two Nobel Prizes",
    born: "Born: 1867-11-07, Warsaw, Poland",
    died: "Died: 1934-07-04, Passy, France",
    url: "https://firebasestorage.googleapis.com/v0/b/historify-ai.firebasestorage.app/o/avatars%2Fa0afd408-fa5a-43f7-8723-4d50642ce210_MarieCurie.jpg?alt=media&token=32195928-02bf-4fd8-894f-4fb95badddb4",
  },
  {
    key: "mandela",
    name: "Nelson Mandela",
    description: "Anti-apartheid revolutionary and former President of South Africa",
    born: "Born: 1918-07-18, Mvezo, South Africa",
    died: "Died: 2013-12-05, Johannesburg, South Africa",
    url: "https://firebasestorage.googleapis.com/v0/b/historify-ai.firebasestorage.app/o/avatars%2Fd93a9e35-9e9b-42cd-afd4-5d53e2329167_NelsonMandela.jpg?alt=media&token=55a85578-412a-4bf2-86ed-ba9c87c7b29e",
  },
  {
    key: "lovelace",
    name: "Ada Lovelace",
    description: "Wrote the first algorithm intended for a computer",
    born: "Born: 1815-12-10, London, United Kingdom",
    died: "Died: 1852-11-27, Marylebone, United Kingdom",
    url: "https://firebasestorage.googleapis.com/v0/b/historify-ai.firebasestorage.app/o/avatars%2Fe44e050a-f408-4698-a6d0-6f607fd2579b_AdaLovelace.jpg?alt=media&token=e82217a3-9b73-45ac-a932-1815dd762368",
  },
  {
    key: "darwin",
    name: "Charles Darwin",
    description: "Naturalist known for the theory of evolution",
    born: "Born: 1809-02-12, Shrewsbury, United Kingdom",
    died: "Died: 1882-04-19, Downe, United Kingdom",
    url: "https://firebasestorage.googleapis.com/v0/b/historify-ai.firebasestorage.app/o/avatars%2F1cb7486d-da10-44ac-b068-483147b76226_CharlesDarwin.jpg?alt=media&token=487ff003-b5f3-4c2a-8510-3c1e3e6de016",
  },
];

function easeOutQuad(t: number) {
  return 1 - (1 - t) * (1 - t);
}

type LandingLeaderboardTab = "overall" | "daily" | "levelup";
type LandingDailySubTab = "today" | "alltime";

type LandingLeaderboardEntry = {
  rank: number;
  player_id: string;
  display_name: string;
  avatar_url: string | null;
  is_ai: boolean;
  is_friend: boolean;
  avg_accuracy: number;
  games_played: number;
  rounds_won: number;
  current_level: number;
  best_accuracy: number;
};

const LEADERBOARD_OVERALL: LandingLeaderboardEntry[] = [
  { rank: 1, player_id: "p5", display_name: "Jamal Wright", avatar_url: null, is_ai: false, is_friend: false, avg_accuracy: 91, games_played: 124, rounds_won: 12, current_level: 7, best_accuracy: 96 },
  { rank: 2, player_id: "p2", display_name: "Mina Kovač", avatar_url: null, is_ai: false, is_friend: true, avg_accuracy: 93, games_played: 110, rounds_won: 10, current_level: 6, best_accuracy: 98 },
  { rank: 3, player_id: "p1", display_name: "Alex Rivera", avatar_url: null, is_ai: false, is_friend: false, avg_accuracy: 87, games_played: 98, rounds_won: 8, current_level: 5, best_accuracy: 94 },
  { rank: 4, player_id: "p6", display_name: "Priya Patel", avatar_url: null, is_ai: false, is_friend: false, avg_accuracy: 85, games_played: 92, rounds_won: 7, current_level: 5, best_accuracy: 92 },
  { rank: 5, player_id: "p7", display_name: "Liam O'Connor", avatar_url: null, is_ai: true, is_friend: false, avg_accuracy: 82, games_played: 80, rounds_won: 6, current_level: 4, best_accuracy: 89 },
  { rank: 6, player_id: "p4", display_name: "Sara Bianchi", avatar_url: null, is_ai: false, is_friend: true, avg_accuracy: 80, games_played: 75, rounds_won: 5, current_level: 4, best_accuracy: 88 },
  { rank: 7, player_id: "p3", display_name: "Theo Lambert", avatar_url: null, is_ai: true, is_friend: false, avg_accuracy: 70, games_played: 60, rounds_won: 4, current_level: 3, best_accuracy: 78 },
];

const LEADERBOARD_DAILY_TODAY: LandingLeaderboardEntry[] = [
  { rank: 1, player_id: "p2", display_name: "Mina Kovač", avatar_url: null, is_ai: false, is_friend: true, avg_accuracy: 96, games_played: 4, rounds_won: 3, current_level: 6, best_accuracy: 98 },
  { rank: 2, player_id: "p1", display_name: "Alex Rivera", avatar_url: null, is_ai: false, is_friend: false, avg_accuracy: 94, games_played: 3, rounds_won: 2, current_level: 5, best_accuracy: 94 },
  { rank: 3, player_id: "p5", display_name: "Jamal Wright", avatar_url: null, is_ai: false, is_friend: false, avg_accuracy: 91, games_played: 5, rounds_won: 3, current_level: 7, best_accuracy: 96 },
  { rank: 4, player_id: "p4", display_name: "Sara Bianchi", avatar_url: null, is_ai: false, is_friend: true, avg_accuracy: 88, games_played: 4, rounds_won: 2, current_level: 4, best_accuracy: 88 },
  { rank: 5, player_id: "p9", display_name: "Emma Dubois", avatar_url: null, is_ai: false, is_friend: false, avg_accuracy: 86, games_played: 3, rounds_won: 1, current_level: 4, best_accuracy: 86 },
];

const LEADERBOARD_DAILY_ALLTIME: LandingLeaderboardEntry[] = [
  { rank: 1, player_id: "p5", display_name: "Jamal Wright", avatar_url: null, is_ai: false, is_friend: false, avg_accuracy: 91, games_played: 452, rounds_won: 112, current_level: 7, best_accuracy: 96 },
  { rank: 2, player_id: "p2", display_name: "Mina Kovač", avatar_url: null, is_ai: false, is_friend: true, avg_accuracy: 93, games_played: 410, rounds_won: 98, current_level: 6, best_accuracy: 98 },
  { rank: 3, player_id: "p1", display_name: "Alex Rivera", avatar_url: null, is_ai: false, is_friend: false, avg_accuracy: 87, games_played: 389, rounds_won: 86, current_level: 5, best_accuracy: 94 },
  { rank: 4, player_id: "p6", display_name: "Priya Patel", avatar_url: null, is_ai: false, is_friend: false, avg_accuracy: 85, games_played: 371, rounds_won: 74, current_level: 5, best_accuracy: 92 },
  { rank: 5, player_id: "p7", display_name: "Liam O'Connor", avatar_url: null, is_ai: true, is_friend: false, avg_accuracy: 82, games_played: 340, rounds_won: 62, current_level: 4, best_accuracy: 89 },
  { rank: 6, player_id: "p4", display_name: "Sara Bianchi", avatar_url: null, is_ai: false, is_friend: true, avg_accuracy: 80, games_played: 312, rounds_won: 55, current_level: 4, best_accuracy: 88 },
];

const LEADERBOARD_LEVELUP: LandingLeaderboardEntry[] = [
  { rank: 1, player_id: "p5", display_name: "Jamal Wright", avatar_url: null, is_ai: false, is_friend: false, avg_accuracy: 96, games_played: 124, rounds_won: 12, current_level: 12, best_accuracy: 96 },
  { rank: 2, player_id: "p2", display_name: "Mina Kovač", avatar_url: null, is_ai: false, is_friend: true, avg_accuracy: 98, games_played: 110, rounds_won: 10, current_level: 11, best_accuracy: 98 },
  { rank: 3, player_id: "p1", display_name: "Alex Rivera", avatar_url: null, is_ai: false, is_friend: false, avg_accuracy: 94, games_played: 98, rounds_won: 8, current_level: 9, best_accuracy: 94 },
  { rank: 4, player_id: "p6", display_name: "Priya Patel", avatar_url: null, is_ai: false, is_friend: false, avg_accuracy: 92, games_played: 92, rounds_won: 7, current_level: 8, best_accuracy: 92 },
  { rank: 5, player_id: "p7", display_name: "Liam O'Connor", avatar_url: null, is_ai: true, is_friend: false, avg_accuracy: 89, games_played: 80, rounds_won: 6, current_level: 7, best_accuracy: 89 },
];

function MainLeaderboard() {
  const tl = useTranslations("landing");
  const tlb = useTranslations("leaderboard");
  const locale = useLocale();
  const [activeTab, setActiveTab] = useState<LandingLeaderboardTab>("overall");
  const [activeSubTab, setActiveSubTab] = useState<LandingDailySubTab>("today");
  const [filter, setFilter] = useState({ humans: false, ai: false, friends: false });

  const allRows = activeTab === "daily"
    ? (activeSubTab === "today" ? LEADERBOARD_DAILY_TODAY : LEADERBOARD_DAILY_ALLTIME)
    : activeTab === "levelup"
      ? LEADERBOARD_LEVELUP
      : LEADERBOARD_OVERALL;

  const filteredRows = useMemo(() => {
    const rows = !filter.humans && !filter.ai && !filter.friends ? allRows : allRows.filter(
      (e) => (filter.humans && !e.is_ai) || (filter.ai && e.is_ai) || (filter.friends && e.is_friend)
    );
    return [...rows].sort((a, b) => {
      if (activeTab === "levelup") return (b.current_level ?? 0) - (a.current_level ?? 0);
      return (b.avg_accuracy ?? 0) - (a.avg_accuracy ?? 0);
    });
  }, [allRows, filter, activeTab]);

  const ownRank = useMemo(() => {
    const idx = filteredRows.findIndex((e) => e.player_id === "p1");
    return idx >= 0 ? idx + 1 : null;
  }, [filteredRows]);

  const summaryLabel = activeTab === "daily"
    ? `${tlb("daily")} ${tlb(activeSubTab === "today" ? "today" : "all_time")}`
    : activeTab === "levelup"
      ? tlb("level_up")
      : tlb("overall");

  const podium = useMemo(() => {
    if (filteredRows.length < 3) return [];
    return [
      { entry: filteredRows[1], place: 2, className: lbStyles.podiumSilver, height: "85%" },
      { entry: filteredRows[0], place: 1, className: lbStyles.podiumGold, height: "100%" },
      { entry: filteredRows[2], place: 3, className: lbStyles.podiumBronze, height: "85%" },
    ];
  }, [filteredRows]);

  const getInitials = (name: string | null): string => {
    if (!name) return "?";
    return name.trim().split(/\s+/).map((w) => w[0]).join("").toUpperCase().slice(0, 2);
  };

  const getOrdinalSuffix = (n: number): string => {
    const category = new Intl.PluralRules(locale, { type: "ordinal" }).select(n);
    const suffixKey = `rank_suffix_${category}` as "rank_suffix_one" | "rank_suffix_two" | "rank_suffix_few" | "rank_suffix_many" | "rank_suffix_other";
    return (tlb(suffixKey) as string) ?? "";
  };

  const accuracyNode = (acc: number | undefined) =>
    acc === undefined || acc === null ? (
      "—"
    ) : (
      <span style={{ color: getAccuracyColor(acc) }}>{Math.round(acc)}%</span>
    );

  const avatarNode = (entry: LandingLeaderboardEntry, large = false) => {
    if (entry.avatar_url) {
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={toProxiedImageUrl(entry.avatar_url) ?? ""}
          alt=""
          className={`${styles.lbAvatar} ${large ? styles.lbAvatarLg : ""}`}
          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
        />
      );
    }
    return (
      <span className={`${styles.lbAvatar} ${large ? styles.lbAvatarLg : ""} ${entry.is_ai ? styles.lbAvatarAi : ""}`} aria-hidden="true">
        {entry.is_ai ? "AI" : getInitials(entry.display_name)}
      </span>
    );
  };

  const subtitleFor = (entry: LandingLeaderboardEntry) => {
    if (activeTab === "overall") {
      return `${tlb("rounds_won", { n: entry.rounds_won ?? 0 })} · ${tlb("games_played_subtitle", { n: entry.games_played ?? 0 })}`;
    }
    if (activeTab === "daily") return tlb("games_played_subtitle", { n: entry.games_played ?? 0 });
    return tlb("games_played_subtitle", { n: entry.games_played ?? 0 });
  };

  const renderRank = (rank: number) =>
    rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : rank;

  return (
    <div className={styles.lbWidget}>
      <div className={lbStyles.tabRow}>
        {(["overall", "daily", "levelup"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`${lbStyles.tab} ${activeTab === tab ? lbStyles.tabActive : ""}`}
          >
            {tab === "overall" ? tlb("overall") : tab === "daily" ? tlb("daily") : tlb("level_up")}
          </button>
        ))}
      </div>

      {activeTab === "daily" && (
        <div className={lbStyles.subTabRow}>
          <button
            type="button"
            onClick={() => setActiveSubTab("today")}
            className={`${lbStyles.subTab} ${activeSubTab === "today" ? lbStyles.subTabActive : ""}`}
          >
            {tlb("today")}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab("alltime")}
            className={`${lbStyles.subTab} ${activeSubTab === "alltime" ? lbStyles.subTabActive : ""}`}
          >
            {tlb("all_time")}
          </button>
        </div>
      )}

      <div className={`${lbStyles.filterRow} ${styles.lbFilterRow}`}>
        <button
          type="button"
          onClick={() => setFilter((f) => ({ ...f, humans: !f.humans }))}
          className={`${lbStyles.filterChip} ${filter.humans ? lbStyles.filterChipActive : ""}`}
          aria-pressed={filter.humans}
        >
          {tlb("filter_humans")}
        </button>
        <button
          type="button"
          onClick={() => setFilter((f) => ({ ...f, ai: !f.ai }))}
          className={`${lbStyles.filterChip} ${filter.ai ? lbStyles.filterChipActive : ""}`}
          aria-pressed={filter.ai}
        >
          {tlb("filter_ai")}
        </button>
        <button
          type="button"
          onClick={() => setFilter((f) => ({ ...f, friends: !f.friends }))}
          className={`${lbStyles.friendsToggle} ${filter.friends ? lbStyles.friendsToggleActive : ""}`}
          aria-pressed={filter.friends}
        >
          {tlb("filter_friends")}
        </button>
      </div>

      {ownRank !== null && ownRank > 0 && (
        <div className={lbStyles.summaryLine}>
          {tlb("summary_line", { rank: ownRank, suffix: getOrdinalSuffix(ownRank), tab: summaryLabel })}
        </div>
      )}

      {podium.length === 3 && (
        <div className={`${lbStyles.card} ${styles.lbCard}`}>
          <div className={`${lbStyles.podium} ${styles.lbPodium}`}>
            {podium.map((slot) => (
              <div
                key={slot.entry.player_id}
                className={`${lbStyles.podiumItem} ${slot.className}`}
                style={{ height: slot.height }}
              >
                <span className={`${lbStyles.podiumRank} ${slot.place === 1 ? lbStyles.podiumRankGold : slot.place === 2 ? lbStyles.podiumRankSilver : lbStyles.podiumRankBronze}`}>{slot.place}</span>
                {slot.place === 1 && <span className={lbStyles.crown}>👑</span>}
                {avatarNode(slot.entry, true)}
                <span className={lbStyles.podiumName}>{slot.entry.display_name}</span>
                <span className={lbStyles.podiumScore}>
                  {activeTab === "levelup" ? (
                    <span style={{ color: "var(--gh-violet)" }}>{slot.entry.current_level}</span>
                  ) : (
                    accuracyNode(slot.entry.avg_accuracy)
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {filteredRows.length === 0 ? (
        <div className={lbStyles.emptyState}>{tl("lb_empty")}</div>
      ) : (
        <div className={`${lbStyles.card} ${lbStyles.list} ${styles.lbCard}`}>
          {filteredRows.map((entry, idx) => {
            const rank = idx + 1;
            const isMe = entry.player_id === "p1";
            return (
              <div key={entry.player_id} className={`${lbStyles.listRow} ${isMe ? lbStyles.listRowMe : ""}`}>
                <span className={lbStyles.listRank}>{renderRank(rank)}</span>
                {avatarNode(entry)}
                <div className={lbStyles.listNameCol}>
                  <span className={lbStyles.listName}>
                    <span className={styles.lbNameText}>{entry.display_name}</span>
                    {entry.is_ai ? <span className={lbStyles.aiBadge}>AI</span> : null}
                  </span>
                  <span className={lbStyles.listMeta}>{subtitleFor(entry)}</span>
                </div>
                <div className={lbStyles.listScoreCol}>
                  {activeTab === "levelup" ? (
                    <>
                      <span className={lbStyles.listScore} style={{ color: "var(--gh-violet)" }}>{tlb("level_subtitle", { n: entry.current_level })}</span>
                      <span className={lbStyles.listAcc}>{accuracyNode(entry.best_accuracy)}</span>
                    </>
                  ) : (
                    <span className={lbStyles.listScore}>{accuracyNode(entry.avg_accuracy)}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function LandingV2Prototype() {
  const [topbarSolid, setTopbarSolid] = useState(false);
  const [showTopbarExtras, setShowTopbarExtras] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [heroIndex, setHeroIndex] = useState(0);
  const [avatarIndex, setAvatarIndex] = useState(0);
  const [demoPhase, setDemoPhase] = useState(0);
  const [demoLoop, setDemoLoop] = useState(0);
  const [demoXp, setDemoXp] = useState(0);
  const [whereLbExpanded, setWhereLbExpanded] = useState(false);
  const [whereCluesExpanded, setWhereCluesExpanded] = useState(false);
  const [whenLbExpanded, setWhenLbExpanded] = useState(false);
  const [whenCluesExpanded, setWhenCluesExpanded] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const router = useRouter();
  const t = useTranslations("auth");
  const tl = useTranslations("landing");
  const tg = useTranslations("game");
  const tc = useTranslations("consent");
  const tlb = useTranslations("leaderboard");
  const tn = useTranslations("nav");
  const trk = useTranslations("rank");
  const tgd = useTranslations("grow_deck");
  const [guestBusy, setGuestBusy] = useState(false);
  const [guestError, setGuestError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const demoCounterRef = useRef<number | null>(null);
  const guestBusyRef = useRef(false);
  const topbarRef = useRef<HTMLElement>(null);
  const heroLogoRef = useRef<HTMLHeadingElement>(null);
  const heroCtaRef = useRef<HTMLButtonElement>(null);

  // Hydration gate (GUEST-FIX-FIRSTVISIT-1031-005): Play Now is inert until
  // mounted so a pre-hydration tap can't be silently dropped.
  useEffect(() => setHydrated(true), []);

  // Scroll reveal
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      // No IntersectionObserver: show everything instead of leaving sections invisible.
      const all: Record<string, boolean> = {};
      document.querySelectorAll("[data-reveal]").forEach((el) => {
        if (el.id) all[el.id] = true;
      });
      setRevealed(all);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        const ids = entries.filter((e) => e.isIntersecting).map((e) => e.target.id).filter(Boolean) as string[];
        if (ids.length === 0) return;
        setRevealed((prev) => {
          const next = { ...prev };
          ids.forEach((id) => { next[id] = true; });
          return next;
        });
      },
      { threshold: 0.05, rootMargin: "0px 0px -40px 0px" }
    );
    document.querySelectorAll("[data-reveal]").forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, []);

  // Topbar scroll state
  useEffect(() => {
    const onScroll = () => setTopbarSolid((window.scrollY || window.pageYOffset) > 40);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close the mobile menu on Escape or when the page scrolls away from where it opened
  useEffect(() => {
    if (!menuOpen) return;
    const startY = window.scrollY;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    const onScroll = () => { if (Math.abs(window.scrollY - startY) > 80) setMenuOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll);
    };
  }, [menuOpen]);

  // Show topbar logo + Play Now only when the hero logo and CTA are hidden by the topbar
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || !topbarRef.current) return;
    const topbarHeight = topbarRef.current.offsetHeight;
    const visible = { logo: true, cta: true };
    const update = () => setShowTopbarExtras(!visible.logo && !visible.cta);
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.target === heroLogoRef.current) visible.logo = e.isIntersecting;
          if (e.target === heroCtaRef.current) visible.cta = e.isIntersecting;
        });
        update();
      },
      { threshold: 0, rootMargin: `-${topbarHeight}px 0px 0px 0px` }
    );
    if (heroLogoRef.current) obs.observe(heroLogoRef.current);
    if (heroCtaRef.current) obs.observe(heroCtaRef.current);
    update();
    return () => obs.disconnect();
  }, []);

  // Hero slideshow
  useEffect(() => {
    const id = setInterval(() => setHeroIndex((i) => (i + 1) % HERO_IMAGES.length), 5000);
    return () => clearInterval(id);
  }, []);

  // Avatar card slideshow
  useEffect(() => {
    const id = setInterval(() => setAvatarIndex((i) => (i + 1) % AVATAR_PREVIEWS.length), 3500);
    return () => clearInterval(id);
  }, []);

  // Mini-demo phase loop
  useEffect(() => {
    const phases: [number, number][] = [
      [0, 2200],
      [1, 2200],
      [2, 2200],
      [3, 3400],
    ];

    const runPhase = (idx: number) => {
      const [phase, wait] = phases[idx];
      setDemoPhase(phase);
      setDemoLoop((l) => l + 1);
      if (phase === 3) {
        // animate XP counter
        const start = 0;
        const end = DEMO_XP;
        const startTime = performance.now();
        const duration = 1200;
        const tick = (now: number) => {
          const t = Math.min(1, (now - startTime) / duration);
          setDemoXp(Math.round(start + (end - start) * easeOutQuad(t)));
          if (t < 1) {
            demoCounterRef.current = requestAnimationFrame(tick);
          }
        };
        demoCounterRef.current = requestAnimationFrame(tick);
      }
      return new Promise<void>((resolve) => setTimeout(resolve, wait));
    };

    let cancelled = false;
    (async () => {
      // eslint-disable-next-line no-constant-condition
      while (!cancelled) {
        for (let i = 0; i < phases.length; i++) {
          if (cancelled) break;
          await runPhase(i);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (demoCounterRef.current) cancelAnimationFrame(demoCounterRef.current);
    };
  }, []);

  // Guest-first entry (GUEST-BUILD-ANONSIGNIN-1029-003): Play Now resolves or
  // creates an anonymous session and drops the visitor into Journey stage 1
  // with no sign-in. An already-signed-in session (registered or existing
  // guest) goes straight to /home; failures render inline on the CTA — no
  // modal. The CTA is disabled while in flight so a double-tap cannot create
  // two guest accounts. The Sign in entry routes returning users to /login.
  const playAsGuest = async () => {
    // Ref-based guard: useState updates are async, so two rapid clicks can
    // both observe guestBusy=false — the ref closes that double-tap window
    // (GUEST-FIX-FIRSTVISIT-1031-005).
    if (guestBusyRef.current) return;
    guestBusyRef.current = true;
    setGuestBusy(true);
    setGuestError(null);
    let navigated = false;
    try {
      const result = await ensureGuestSession();
      if (result === "existing") {
        navigated = true;
        router.push("/home");
        return;
      }
      if (result === "error") {
        const errorText = "Unable to start a guest session — please try again.";
        setGuestError(
          detectCookiesBlocked()
            ? t("cookies_blocked_notice")
            : mapAuthError(errorText, t("err_network"))
        );
        return;
      }
      const res = await fetch("/api/journey/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stageNumber: 1 }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "Unable to start the game — please try again.");
      }
      const started = (await res.json()) as {
        stageId: string;
        playthroughId: string;
        gameId: string;
      };
      writeActivePlaythrough({
        stageId: started.stageId,
        playthroughId: started.playthroughId,
        gameId: started.gameId,
      });
      // Marker for the /home fallback: if a residual redirect race still
      // lands a brand-new guest on /home, it resumes this game once
      // (GUEST-FIX-FIRSTVISIT-1031-005). Storage may be blocked — optional.
      try {
        sessionStorage.setItem("gh_guest_launch", JSON.stringify({ gameId: started.gameId, ts: Date.now() }));
      } catch {}
      navigated = true;
      router.replace(`/practice/${started.gameId}`);
    } catch (err) {
      setGuestError(
        mapAuthError(
          err instanceof Error ? err.message : tl("start_error"),
          t("err_network")
        )
      );
    } finally {
      if (!navigated) {
        guestBusyRef.current = false;
        setGuestBusy(false);
      }
    }
  };

  const phaseTitle = [tl("demo_t1"), tl("demo_t2"), tl("demo_t3"), tl("demo_t4")][demoPhase];
  const phaseBody = [tl("demo_b1"), tl("demo_b2"), tl("demo_b3"), tl("demo_b4")][demoPhase];

  const eraPairs = useMemo(() => Object.entries(ERA_STOCK_IMAGES), []);
  const regionPairs = useMemo(() => Object.entries(REGION_STOCK_IMAGES), []);
  const doubleEras = useMemo(() => [...eraPairs, ...eraPairs], [eraPairs]);
  const doubleRegions = useMemo(() => [...regionPairs, ...regionPairs], [regionPairs]);

  return (
    <div className={styles.page}>
      <header
        ref={topbarRef}
        className={`${styles.topbar} ${topbarSolid ? styles.topbarSolid : ""} ${showTopbarExtras ? styles.topbarHasExtras : ""} [@media(max-width:1024px)]:justify-between!`}
      >
        <div className={showTopbarExtras ? "" : "hidden [@media(max-width:1024px)]:block"}>
          <a className={styles.brand} href="#hero" aria-label={tl("back_to_top")}>
            <BrandMark size={32} />
          </a>
        </div>

        <nav className={`${styles.topnav} [@media(max-width:1024px)]:flex!`} aria-label={tl("nav_label")}>
          <a href="#how" onClick={() => setMenuOpen(false)} className="[@media(max-width:1024px)]:hidden">{tl("nav_how")}</a>
          <a href="#ai" onClick={() => setMenuOpen(false)} className="[@media(max-width:1024px)]:hidden">{tl("nav_ai")}</a>
          <a href="#explore" onClick={() => setMenuOpen(false)} className="[@media(max-width:1024px)]:hidden">{tl("nav_explore")}</a>
          <a href="#fun" onClick={() => setMenuOpen(false)} className="[@media(max-width:1024px)]:hidden">{tl("nav_why")}</a>
          <button type="button" onClick={() => router.push("/login")} disabled={!hydrated} className={`${styles.playNowBtn} ${styles.topbarCta} [@media(max-width:1024px)]:min-w-0! [@media(max-width:1024px)]:px-3!`}>{tl("nav_signin")}</button>
          <div className="[@media(max-width:1024px)]:hidden">
            <LanguageDropdown />
          </div>
        </nav>

        <button
          type="button"
          className={`${styles.hamburger} ${menuOpen ? styles.hamburgerOpen : ""}`}
          aria-label={menuOpen ? tl("close_menu") : tl("open_menu")}
          aria-expanded={menuOpen}
          aria-controls="landing-menu"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <span />
          <span />
          <span />
        </button>

        <nav
          id="landing-menu"
          className={`${styles.mobileMenu} ${menuOpen ? styles.mobileMenuOpen : ""}`}
          aria-label={tl("nav_label")}
        >
          <a href="#how" onClick={() => setMenuOpen(false)}>{tl("nav_how")}</a>
          <a href="#ai" onClick={() => setMenuOpen(false)}>{tl("nav_ai")}</a>
          <a href="#explore" onClick={() => setMenuOpen(false)}>{tl("nav_explore")}</a>
          <a href="#fun" onClick={() => setMenuOpen(false)}>{tl("nav_why")}</a>
          <a href="/login" onClick={(e) => { e.preventDefault(); setMenuOpen(false); router.push("/login"); }}>{tl("nav_signin")}</a>
          <LanguageDropdown />
        </nav>

        {showTopbarExtras && (
          <>
            <button
              type="button"
              onClick={() => void playAsGuest()}
              disabled={guestBusy || !hydrated}
              className={`${styles.playNowBtn} ${styles.topbarCta} [@media(max-width:1024px)]:min-w-0! [@media(max-width:1024px)]:px-3!`}
            >
              {tl("play_now")}
            </button>
            {guestError && (
              <span role="alert" className={styles.errorInline}>
                {guestError}
              </span>
            )}
          </>
        )}
      </header>

      {/* ── HERO ── */}
      <section className={styles.hero} id="hero" aria-label={tl("hero_label")}>
        <div className={styles.heroSlides} aria-hidden="true">
          {HERO_IMAGES.map((img, i) => (
            <div
              key={img.src}
              className={`${styles.heroSlide} ${i === heroIndex ? styles.heroSlideActive : ""}`}
              style={{ backgroundImage: `url(${img.src})` }}
            />
          ))}
        </div>
        <div className={styles.heroScrim} aria-hidden="true" />
        <div className={styles.heroInner}>
          <p className={styles.eyebrowCenter}>
            <span className={styles.eyebrow}>{tl("eyebrow_fun")}</span>
          </p>
          <h1 ref={heroLogoRef} className={styles.heroLogo}>
            <HeroLogo className={styles.heroLogoImg} />
          </h1>
          <p className={styles.heroTagline}>
            {tl("hero_tagline")}
          </p>
          <div className={styles.heroCtaRow}>
            <button
              ref={heroCtaRef}
              type="button"
              onClick={() => void playAsGuest()}
              disabled={guestBusy || !hydrated}
              className={styles.playNowBtn}
            >
              {guestBusy ? tl("starting") : tl("play_now")}
            </button>
          </div>
          {guestError ? (
            <p role="alert" className={styles.errorText}>
              {guestError}
            </p>
          ) : (
            <p className={styles.heroNote}>{tl("hero_note")}</p>
          )}
          <div className={styles.heroDots}>
            {HERO_IMAGES.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setHeroIndex(i)}
                className={`${styles.heroDot} ${i === heroIndex ? styles.heroDotActive : ""}`}
                aria-label={tl("slide_n", { n: i + 1 })}
                aria-current={i === heroIndex}
              />
            ))}
          </div>
        </div>
        <div className={styles.scrollInd} aria-hidden="true">
          <span>{tl("scroll")}</span>
          <span className={styles.mouse} />
        </div>
      </section>

      {/* ── HOW TO PLAY ── */}
      <section className={styles.sec} id="how" data-reveal="how">
        <div className={styles.wrap}>
          <div className={`${styles.secHead} ${revealed.how ? styles.in : ""}`}>
            <p className={styles.eyebrowCenter}>
              <span className={styles.eyebrow}>{tl("nav_how")}</span>
            </p>
            <h2 className={styles.secHeadH2}>{tl("how_title")}</h2>
            <p className={styles.secHeadP}>{tl("how_sub")}</p>
          </div>

          <div className={`${styles.stepsRow} ${revealed.how ? styles.in : ""}`}>
            <div className={styles.stepCard}>
              <span className={styles.stepNum}>01</span>
              <h3 className={styles.stepTitle}>{tl("step_look")}</h3>
              <p className={styles.stepDesc}>{tl("step_look_desc")}</p>
            </div>
            <div className={styles.stepArrow} aria-hidden="true">→</div>
            <div className={styles.stepCard}>
              <span className={styles.stepNum}>02</span>
              <h3 className={styles.stepTitle}>{tl("step_guess")}</h3>
              <p className={styles.stepDesc}>{tl("step_guess_desc")}</p>
            </div>
            <div className={styles.stepArrow} aria-hidden="true">→</div>
            <div className={styles.stepCard}>
              <span className={styles.stepNum}>03</span>
              <h3 className={styles.stepTitle}>{tl("step_learn")}</h3>
              <p className={styles.stepDesc}>{tl("step_learn_desc")}</p>
            </div>
          </div>

          <div className={`${styles.demo} ${revealed.how ? styles.in : ""}`}>
            <div className={styles.demoCard}>
              <div className={styles.demoView}>
                {demoPhase === 0 && (
                  <div key={`see-${demoLoop}`} className={styles.demoScene}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/prototype/landing/berlinwall.webp" alt={tl("demo_scene_alt")} className={styles.demoSceneImg} />
                  </div>
                )}
                {demoPhase === 1 && (
                  <div key={`where-${demoLoop}`} className={styles.demoWhere}>
                    <div className={styles.demoMapWrap}>
                      <GameMap
                        guessLocation={{ lat: 52.5163, lng: 13.3777 }}
                        onSetLocation={() => {}}
                        localPlayerAvatarUrl={MOCK_PLAYERS[0].avatarUrl}
                        hideZoomControls
                        flyToTarget={DEMO_FLY_TO_BERLIN}
                      />
                    </div>
                    <p className={styles.demoWhereText}>{tl("demo_guess_place")}</p>
                  </div>
                )}
                {demoPhase === 2 && (
                  <div key={`when-${demoLoop}`} className={styles.demoWhen}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/icons/when.webp" alt={tl("demo_when_alt")} width={40} height={40} className={styles.demoWhenIcon} />
                    <div className={styles.demoYearPickerWrap}>
                      <YearPicker
                        value={DEMO_YEAR_END}
                        onChange={() => {}}
                        min={1900}
                        max={2025}
                        valueIsCommitted
                        className={styles.demoYearPicker}
                      />
                    </div>
                    <p className={styles.demoWhenText}>{tl("demo_guess_year", { year: DEMO_YEAR_END })}</p>
                  </div>
                )}
                {demoPhase === 3 && (
                  <div key={`reveal-${demoLoop}`} className={styles.demoReveal}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/prototype/landing/berlinwall.webp" alt="" className={styles.demoSceneImg} />
                    <div
                      style={{
                        position: "absolute",
                        inset: 0,
                        background: "linear-gradient(180deg, rgba(8,12,20,.55) 0%, rgba(8,12,20,.80) 100%)",
                        zIndex: 1,
                      }}
                      aria-hidden="true"
                    />
                    <div
                      style={{
                        position: "relative",
                        zIndex: 2,
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 6,
                      }}
                    >
                      <p className={styles.demoRevealTitle}>{tl("demo_reveal_title")}</p>
                      <p className={styles.demoRevealYear}>1989</p>
                      <div className={styles.demoRevealScore}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/badges/combo_gold.webp" alt={tl("demo_badge_alt")} className={styles.demoBadge} />
                        <span className={styles.demoXp}>{demoXp} XP</span>
                      </div>
                      <p className={styles.demoFact}>{tl("demo_fact")}</p>
                    </div>
                  </div>
                )}
              </div>
              <div className={styles.demoProgress} role="img" aria-label={tl("phase_n", { n: demoPhase + 1 })}>
                {[0, 1, 2, 3].map((p) => (
                  <span
                    key={p}
                    aria-hidden="true"
                    className={`${styles.demoDot} ${p === demoPhase ? styles.demoDotActive : ""}`}
                  />
                ))}
              </div>
              <div className={styles.demoCaption} aria-live="off">
                <p className={styles.demoPhaseTitle}>{phaseTitle}</p>
                <p className={styles.demoPhaseBody}>{phaseBody}</p>
              </div>
            </div>
          </div>

          <div className={`${styles.midCta} ${revealed.how ? styles.in : ""}`}>
            <button
              type="button"
              onClick={() => void playAsGuest()}
              disabled={guestBusy || !hydrated}
              className={styles.playNowBtn}
            >
              {guestBusy ? tl("starting") : tl("play_now")}
            </button>
            <p className={styles.midCtaNote}>{tl("hero_note")}</p>
          </div>
        </div>
      </section>

      {/* ── REAL CARDS ── */}
      <section className={`${styles.sec} ${styles.how}`} id="cards" data-reveal="cards">
        <div className={styles.wrap}>
          <div className={`${styles.secHead} ${revealed.cards ? styles.in : ""}`}>
            <p className={styles.eyebrowCenter}>
              <span className={styles.eyebrow}>{tl("cards_eyebrow")}</span>
            </p>
            <h2 className={styles.secHeadH2}>{tl("cards_title")}</h2>
            <p className={styles.secHeadP}>{tl("cards_sub")}</p>
          </div>

          <div className={`${styles.howCards} ${revealed.cards ? styles.in : ""}`}>
            <p className={styles.howStepLabel}>{tl("step_where")}</p>
            <WhereCard
              roundResults={MOCK_ROUND_RESULTS}
              playerId={MY_PLAYER_ID}
              correctLat={CORRECT_LAT}
              correctLng={CORRECT_LNG}
              correctName={tl("demo_place_name")}
              whereAccPenalty={0}
              guessLat={52.45}
              guessLng={13.38}
              myDistanceKm={MY_DISTANCE_KM}
              whereLbExpanded={whereLbExpanded}
              setWhereLbExpanded={setWhereLbExpanded}
              whereCluesExpanded={whereCluesExpanded}
              setWhereCluesExpanded={setWhereCluesExpanded}
              roundHints={[]}
              snapshotPlayers={MOCK_PLAYERS}
              currentRoundIndex={0}
              isVisible={true}
              bare={false}
              isPractice={false}
            />

            <p className={styles.howStepLabel}>{tl("step_when")}</p>
            <WhenCard
              roundResults={MOCK_ROUND_RESULTS}
              playerId={MY_PLAYER_ID}
              correctYear={CORRECT_YEAR}
              whenAccPenalty={0}
              whenLbExpanded={whenLbExpanded}
              setWhenLbExpanded={setWhenLbExpanded}
              whenCluesExpanded={whenCluesExpanded}
              setWhenCluesExpanded={setWhenCluesExpanded}
              roundHints={[]}
              snapshotPlayers={MOCK_PLAYERS}
              isVisible={true}
              bare={false}
              isPractice={false}
            />

            <p className={styles.howStepLabel}>{tl("step_why")}</p>
            <div className={styles.howWhyCard}>
              <h4>{tl("why_title")}</h4>
              <p>{tl("why_body")}</p>
            </div>
          </div>
        </div>
      </section>

      {/* ── AI IMAGES ── */}
      <section className={`${styles.sec} ${styles.ai}`} id="ai" data-reveal="ai">
        <div className={styles.wrap}>
          <div className={`${styles.secHead} ${revealed.ai ? styles.in : ""}`}>
            <p className={styles.eyebrowCenter}>
              <span className={styles.eyebrow}>{tl("ai_eyebrow")}</span>
            </p>
            <h2 className={styles.secHeadH2}>{tl("ai_title_a")} <span className={styles.orangeText}>{tl("ai_title_b")}</span></h2>
            <p className={styles.secHeadP}>{tl("ai_sub")}</p>
          </div>

          <div className={`${styles.pipeline} ${revealed.ai ? styles.in : ""}`}>
            <div className={styles.pipeLine} aria-hidden="true">
              <span className={styles.pipeDot} />
            </div>
            {PIPELINE.map((node, i) => (
              <div key={node.label} className={styles.pipeNode}>
                <span className={styles.pipeRing}>{i + 1}</span>
                <h4 className={styles.pipeNodeH4}>{tl(`pipe_${i + 1}_label`)}</h4>
                <p className={styles.pipeNodeP}>{tl(`pipe_${i + 1}_desc`)}</p>
              </div>
            ))}
          </div>

          <AiContentNotice />

          <div className={`${styles.aiNote} ${revealed.ai ? styles.in : ""}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/when.webp" alt="" width={28} height={28} className={styles.aiNoteIcon} />
            <p>
              {tl("ai_note")}
            </p>
          </div>
        </div>
      </section>

      {/* ── EXPLORE ── */}
      <section className={`${styles.sec} ${styles.explore}`} id="explore" data-reveal="explore">
        <div className={styles.wrap}>
          <div className={`${styles.secHead} ${revealed.explore ? styles.in : ""}`}>
            <p className={styles.eyebrowCenter}>
              <span className={styles.eyebrow}>{tl("explore_eyebrow")}</span>
            </p>
            <h2 className={styles.secHeadH2}>{tl("explore_title")}</h2>
            <p className={styles.secHeadP}>{tl("explore_sub")}</p>
          </div>

          <div className={`${styles.marqueeWrap} ${styles.erasWrap}`}>
            <p className={styles.marqueeLabel}>{tl("eras")}</p>
            <div className={styles.marqueeTrack}>
              {doubleEras.map(([key, src], i) => (
                <div key={`${key}-${i}`} className={styles.marqueeCard}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={tg(`era_${key}`)} className={styles.marqueeImg} />
                  <span className={styles.marqueeOverlay} />
                  <span className={styles.marqueeText}>{tg(`era_${key}`)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className={`${styles.marqueeWrap} ${styles.regionsWrap}`}>
            <p className={styles.marqueeLabel}>{tl("regions")}</p>
            <div className={`${styles.marqueeTrack} ${styles.marqueeReverse}`}>
              {doubleRegions.map(([key, src], i) => (
                <div key={`${key}-${i}`} className={styles.marqueeCard}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={tg(`region_${key}`)} className={styles.marqueeImg} />
                  <span className={styles.marqueeOverlay} />
                  <span className={styles.marqueeText}>{tg(`region_${key}`)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── FUN & PROGRESS ── */}
      <section className={`${styles.sec} ${styles.fun}`} id="fun" data-reveal="fun">
        <div className={styles.wrap}>
          <div className={`${styles.secHead} ${revealed.fun ? styles.in : ""}`}>
            <p className={styles.eyebrowCenter}>
              <span className={styles.eyebrow}>{tl("eyebrow_fun")}</span>
            </p>
            <h2 className={styles.secHeadH2}>{tl("fun_title_a")} <span className={styles.orangeText}>{tl("fun_title_b")}</span> {tl("fun_title_c")}</h2>
            <p className={styles.secHeadP}>{tl("fun_sub")}</p>
          </div>

          <div className={`${styles.funGrid} ${revealed.fun ? styles.in : ""}`}>
            <div className={styles.funCard}>
              <h4 className={styles.funCardH4}>{tl("badges")}</h4>
              <div className={styles.funBadges}>
                {FUN_BADGES.map(({ src, label }, i) => (
                  <div key={src} className={styles.funBadgeWrap}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={tl(`badge_${label.toLowerCase()}`)} className={styles.funBadge} style={{ animationDelay: `${i * 0.15}s` }} />
                    <span className={styles.funBadgeLabel}>{tl(`badge_${label.toLowerCase()}`)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className={styles.funCard}>
              <h4 className={styles.funCardH4}>{tl("tiers")}</h4>
              <div className={styles.tierRow}>
                {[
                  { label: "85%+", name: "Expert", color: "var(--gh-success)" },
                  { label: "60–84%", name: "Skilled", color: "var(--gh-gold)" },
                  { label: "40–59%", name: "Apprentice", color: "var(--gh-orange)" },
                  { label: "<40%", name: "Beginner", color: "var(--gh-danger)" },
                ].map((t) => (
                  <div key={t.name} className={styles.tier}>
                    <span className={styles.tierDot} style={{ background: t.color }} />
                    <span className={styles.tierLabel}>{t.label}</span>
                    <span className={styles.tierName}>{tl(`tier_${t.name.toLowerCase()}`)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className={styles.funCol}>
              <div className={styles.funCard}>
                <h4 className={styles.funCardH4}>{tl("ranks")}</h4>
                <div className={styles.rankStrip}>
                  {RANK_PREVIEWS.map(({ key }, i) => (
                    <div key={key} className={styles.rankItem}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/images/rank-titles/${key}.jpg`} alt={trk(`rank_${i + 1}`)} className={styles.rankThumb} />
                      <span className={styles.rankTitle}>{trk(`rank_${i + 1}`)}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className={`${styles.xpBar} ${styles.xpCard} ${revealed.fun ? styles.in : ""}`}>
                <div className={styles.xpBarHead}>
                  <span className={styles.xpBarTitle}>{tlb("col_total_xp")}</span>
                  <span className={styles.xpBarValue} style={{ color: getAccuracyColor(92) }}>1,840 / 5,000</span>
                </div>
                <div className={styles.xpBarTrack}>
                  <div className={styles.xpBarFill} style={{ width: "37%" }} />
                </div>
                <p className={styles.xpBarHint}>{tl("xp_hint")}</p>
              </div>
            </div>

            <div className={`${styles.funCard} ${styles.avatarCard}`}>
              <h4 className={styles.funCardH4}>{tl("avatars")}</h4>
              <p className={styles.funCardDesc}>{tl("avatars_desc")}</p>
              <div className={styles.avatarViewport}>
                <div
                  className={styles.avatarTrack}
                  style={{ transform: `translateX(-${avatarIndex * 100}%)` }}
                >
                  {AVATAR_PREVIEWS.map((a, i) => (
                    <div key={a.name} className={styles.avatarSlide} aria-hidden={i !== avatarIndex}>
                      <div className={styles.avatarPerson}>
                        <div className={styles.avatarRing}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={toProxiedImageUrl(a.url) ?? ""}
                            alt={a.name}
                            className={styles.avatarPhoto}
                            loading="lazy"
                            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                          />
                        </div>
                        <h5 className={`font-bebas ${styles.avatarPersonName}`}>{a.name}</h5>
                        <p className={styles.avatarPersonDesc}>{tl(`avatar_${a.key}`)}</p>
                        <p className={styles.avatarPersonMeta}>{tl("born_label", { info: a.born.replace(/^Born:\s*/, "") })}</p>
                        <p className={styles.avatarPersonMeta}>{tl("died_label", { info: a.died.replace(/^Died:\s*/, "") })}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className={styles.avatarDots}>
                {AVATAR_PREVIEWS.map((a, i) => (
                  <button
                    key={a.name}
                    type="button"
                    aria-label={tl("avatar_show", { name: a.name })}
                    aria-current={i === avatarIndex}
                    onClick={() => setAvatarIndex(i)}
                    className={`${styles.avatarDot} ${i === avatarIndex ? styles.avatarDotActive : ""}`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── LEADERBOARD ── */}
      <section className={styles.sec} id="leaderboard" data-reveal="leaderboard">
        <div className={styles.wrap}>
          <div className={`${styles.secHead} ${revealed.leaderboard ? styles.in : ""}`}>
            <p className={styles.eyebrowCenter}>
              <span className={styles.eyebrow}>{tl("lb_eyebrow")}</span>
            </p>
            <h2 className={lbStyles.title}>{tn("leaderboard")}</h2>
            <p className={styles.secHeadP}>{tl("lb_sub")}</p>
          </div>
          <div
            style={{
              opacity: revealed.leaderboard ? 1 : 0,
              transform: revealed.leaderboard ? "translateY(0)" : "translateY(24px)",
              transition: "opacity .7s .15s ease, transform .7s .15s cubic-bezier(.2,.7,.2,1)",
            }}
          >
            <MainLeaderboard />
            <p className={styles.midCtaNote}>{tl("lb_sample_note")}</p>
          </div>
        </div>
      </section>

      {/* ── FAQ ── */}
      <section className={styles.sec} id="faq" data-reveal="faq">
        <div className={styles.wrap}>
          <div className={`${styles.secHead} ${revealed.faq ? styles.in : ""}`}>
            <p className={styles.eyebrowCenter}>
              <span className={styles.eyebrow}>{tl("faq_eyebrow")}</span>
            </p>
            <h2 className={styles.secHeadH2}>{tl("faq_title")}</h2>
          </div>
          <div className={`${styles.faqList} ${revealed.faq ? styles.in : ""}`}>
            {[1, 2, 3, 4].map((n) => (
              <details key={n} className={styles.faqItem}>
                <summary className={styles.faqQ}>{tl(`faq_q${n}`)}</summary>
                <p className={styles.faqA}>{tl(`faq_a${n}`)}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ── FINAL CTA ── */}
      <section className={styles.final} id="play" data-reveal="play">
        <div className={styles.finalBg}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/era-region/medieval.jpg" alt="" className={styles.finalBgImg} />
        </div>
        <div className={styles.finalScrim} aria-hidden="true" />
        <div className={`${styles.finalInner} ${revealed.play ? styles.in : ""}`}>
          <p className={styles.eyebrowCenter}>
            <span className={styles.eyebrow}>{tl("final_eyebrow")}</span>
          </p>
          <h2 className={styles.finalH2}>{tl("final_title")}</h2>
          <p className={styles.finalP}>{tl("final_sub")}</p>
          <div className={styles.finalCtaRow}>
            <button
              type="button"
              onClick={() => void playAsGuest()}
              disabled={guestBusy || !hydrated}
              className={`${styles.playNowBtn} ${styles.ctaBig}`}
            >
              <span className={styles.ctaPulse} />
              {guestBusy ? tl("starting") : tl("play_now")}
            </button>
            {guestError && (
              <p role="alert" className={styles.errorText}>
                {guestError}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* ── FOOTER ── */}
      <footer className={styles.footer}>
        <p className={styles.footerDisc}>
          {tl("footer_disc")}
        </p>
        <div className={styles.footerLinks}>
          <a href="#how">{tl("footer_how")}</a>
          <a href="#ai">{tl("footer_ai")}</a>
          <a href="#explore">{tl("nav_explore")}</a>
          <a href="#fun">{tl("footer_why")}</a>
          <a href="#faq">{tl("faq_title")}</a>
          <a href="/" onClick={(e) => { e.preventDefault(); if (!hydrated) return; void playAsGuest(); }}>{tl("play_now")}</a>
          {guestError && (
            <span role="alert" className={styles.errorInline}>
              {guestError}
            </span>
          )}
        </div>
        <div className={styles.footerLinks}>
          <a href="/help">{tn("help")}</a>
          <a href="/privacy">{tgd("footer_link_privacy")}</a>
          <a href="/terms">{tgd("footer_link_terms")}</a>
          <a
            href="#consent-settings"
            onClick={(e) => { e.preventDefault(); requestConsentReopen(); }}
          >
            {tc("settings")}
          </a>
        </div>
        <p className={styles.footerCopy}>© {new Date().getFullYear()} Dig the Past</p>
      </footer>
    </div>
  );
}
