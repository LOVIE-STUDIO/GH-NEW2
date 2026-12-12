"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from 'next-intl';
import { toProxiedImageUrl } from "@/lib/imageProxy";
import type { CompeteSessionSnapshot } from "@/core/types";
import { useIdentity } from "@/hooks/useIdentity";
import { useLeaveGuard } from "@/hooks/useLeaveGuard";
import { HintModal } from "@/components/HintModal";
import type { HintPurchaseResult } from "@/components/HintModal";
import { RoundResult, AllRoundResult } from "@/core/competeTypes";
import SessionComplete from "@/components/compete/SessionComplete";
import RoundCompleteSection from "@/components/compete/RoundCompleteSection";
import RoundActiveSection from "@/components/compete/RoundActiveSection";
import NotificationBell from "@/components/NotificationBell";
import TopBar from "@/components/layout/TopBar";
import { NavModal } from "@/components/NavModal";
import { AiContentNotice } from "@/components/AiContentNotice";
import { supabaseBrowser, readSession } from "@/core/supabaseBrowser";
import { forceClearAuthStorage, updateCachedDisplayName, updateCachedAvatarUrl } from "@/core/identity";
import { computeTimeRemaining } from "@/core/competeUtils";
import { PracticeSettingsModal, type PracticeModalSettings } from "@/components/practice/PracticeSettingsModal";
import { savePracticeSettings } from "@/components/practice/practiceSettings";
import {
  completeJourneyAttempt,
  findJourneyAttemptForSession,
  type JourneyAttemptRef,
} from "@/app/journey/_components/journeyComplete";
import { clearActivePlaythrough } from "@/app/journey/_components/journeyStorage";
import type { CompleteJourneyPlaythroughResult } from "@/server/journeyCore";
import resultStyles from "@/app/journey/_components/JourneyStageResult.module.css";
import pageStyles from './page.module.css';

export default function PracticeGamePage() {
  const params = useParams<{ gameId: string }>();
  const gameId = typeof params?.gameId === "string" ? params.gameId : "";

  const t = useTranslations('game');
  const tJourney = useTranslations('journey');

  const [snapshot, setSnapshot] = useState<CompeteSessionSnapshot | null>(null);
  const [roundResults, setRoundResults] = useState<RoundResult[] | null>(null);
  const [allRoundResults, setAllRoundResults] = useState<AllRoundResult[] | null>(null);
  const [guessYear, setGuessYear] = useState<number | null>(null);
  const [guessLat, setGuessLat] = useState<number | null>(null);
  const [guessLng, setGuessLng] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [localSubmitted, setLocalSubmitted] = useState(false);
  const [hintModalOpen, setHintModalOpen] = useState(false);
  const [hintResult, setHintResult] = useState<HintPurchaseResult>({
    purchasedIds: [],
    accPenalty: 0,
    xpPenalty: 0,
    whereAccPenalty: 0,
    whenAccPenalty: 0,
  });
  const [whereLbExpanded, setWhereLbExpanded] = useState(true);
  const [whenLbExpanded, setWhenLbExpanded] = useState(true);
  const [whereCluesExpanded, setWhereCluesExpanded] = useState(false);
  const [whenCluesExpanded, setWhenCluesExpanded] = useState(false);
  const [locationName, setLocationName] = useState<string | null>(null);
  const [showNavModal, setShowNavModal] = useState(false);
  const [practiceModalOpen, setPracticeModalOpen] = useState(false);
  const [practiceModalInitial, setPracticeModalInitial] = useState<Partial<PracticeModalSettings> | undefined>(undefined);
  const [practiceCreating, setPracticeCreating] = useState(false);
  const [topbarAccuracy, setTopbarAccuracy] = useState("--");
  const [topbarXp, setTopbarXp] = useState("--");
  const [topbarAvatarUrl, setTopbarAvatarUrl] = useState<string | null>(null);
  const [topbarInitials, setTopbarInitials] = useState("PL");
  const [timeRemaining, setTimeRemaining] = useState<number | null>(null);
  const [showLoadingTimeout, setShowLoadingTimeout] = useState(false);
  const submittedHintPenaltyRef = useRef<{ accPenalty: number; xpPenalty: number; purchasedIds: string[]; whereAccPenalty: number; whenAccPenalty: number }>({
    accPenalty: 0,
    xpPenalty: 0,
    purchasedIds: [],
    whereAccPenalty: 0,
    whenAccPenalty: 0,
  });
  const [journeyPhase, setJourneyPhase] = useState<"pending" | "not-journey" | "failed" | "done">("pending");
  const [journeyAttempt, setJourneyAttempt] = useState<JourneyAttemptRef | null>(null);
  const [journeyResult, setJourneyResult] = useState<CompleteJourneyPlaythroughResult | null>(null);
  const [journeyError, setJourneyError] = useState<string | null>(null);
  const journeyLookupFiredRef = useRef(false);
  const journeyCompletingRef = useRef(false);

  const router = useRouter();

  const { playerId, displayName, isLoading: identityLoading, error: identityError } = useIdentity();
  const guessYearRef = useRef<number | null>(null);
  const guessLatRef = useRef<number | null>(null);
  const guessLngRef = useRef<number | null>(null);
  const autoSubmitFiredRef = useRef(false);

  // Navigation guard: prevent refresh and back button during active game phases
  useLeaveGuard(snapshot?.status, gameId, ["LOBBY", "ROUND_ACTIVE", "ROUND_COMPLETE"]);

  // Fetch initial snapshot
  useEffect(() => {
    if (!gameId || !playerId) return;
    let cancelled = false;

    ;(async () => {
      try {
        const _snapshotController = new AbortController()
        const _snapshotTimeout = setTimeout(() => _snapshotController.abort(), 15_000)
        let response: Response
        try {
          response = await fetch(`/api/practice/${gameId}/snapshot?playerId=${playerId}`, { cache: "no-store", signal: _snapshotController.signal })
        } catch (err: unknown) {
          if (err instanceof Error && err.name === 'AbortError') {
            if (!cancelled) setError(t('load_session_timed_out'))
            return
          }
          throw err
        } finally {
          clearTimeout(_snapshotTimeout)
        }
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error ?? t('failed_load_session'));
        }
        const data = await response.json();
        if (cancelled) return;
        setSnapshot(data);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : t('failed_load_session'));
      }
    })();

    return () => { cancelled = true };
  }, [gameId, playerId]);

  // Auto-start the game when snapshot is in LOBBY status
  useEffect(() => {
    if (!snapshot || snapshot.status !== "LOBBY" || !playerId || busy) return;
    let cancelled = false;

    setBusy(true);
    ;(async () => {
      try {
        // GUEST-BUILD-ANONSIGNIN-1029-003: readSession()'s backoff can serve a
        // stale null for up to 10s right after an anonymous sign-in; the
        // sequential getSession() fallback reads the live SDK session.
        const session = (await readSession())
          ?? (await supabaseBrowser.auth.getSession()).data.session;
        const accessToken = session?.access_token;
        if (!accessToken) throw new Error(t('not_authenticated'));

        const response = await fetch(`/api/practice/${gameId}/start`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ playerId }),
        });

        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error ?? t('failed_start_game'));
        }

        const data = await response.json();
        if (cancelled) return;
        setSnapshot(data);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : t('failed_start_game'));
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();

    return () => { cancelled = true };
  }, [snapshot?.status, snapshot?.gameId, gameId, playerId, snapshot]);

  // Lobby TopBar: fetch viewer stats + profile
  useEffect(() => {
    if (!playerId) return;
    (async () => {
      try {
        const { data: stats } = await supabaseBrowser
          .from('player_global_stats')
          .select('avg_accuracy,total_xp')
          .eq('player_id', playerId)
          .single();
        if (stats) {
          setTopbarAccuracy(String(Math.round(Number(stats.avg_accuracy))));
          setTopbarXp(Number(stats.total_xp).toLocaleString('fr-FR'));
        }
      } catch {}
      try {
        const { data: profile } = await supabaseBrowser
          .from('profiles')
          .select('display_name,avatar_url')
          .eq('id', playerId)
          .single();
        if (profile) {
          if (profile.avatar_url) setTopbarAvatarUrl(profile.avatar_url);
          if (profile.display_name) setTopbarInitials(profile.display_name.slice(0, 2).toUpperCase());
          if (profile.display_name) updateCachedDisplayName(profile.display_name);
          if (profile.avatar_url) updateCachedAvatarUrl(profile.avatar_url);
        }
      } catch {}
    })();
  }, [playerId]);

  // Reset card expansion when round changes
  useEffect(() => {
    setWhereLbExpanded(true);
    setWhenLbExpanded(true);
    setWhereCluesExpanded(false);
    setWhenCluesExpanded(false);
  }, [snapshot?.currentRoundIndex]);

  // Reset guess inputs whenever the active round changes
  useEffect(() => {
    if (!snapshot) return;
    setGuessYear(null);
    guessYearRef.current = null;
    setGuessLat(null);
    guessLatRef.current = null;
    setGuessLng(null);
    guessLngRef.current = null;
    setLocalSubmitted(false);
    autoSubmitFiredRef.current = false;
    setRoundResults(null);
    setHintResult({ purchasedIds: [], accPenalty: 0, xpPenalty: 0, whereAccPenalty: 0, whenAccPenalty: 0 });
    submittedHintPenaltyRef.current = { accPenalty: 0, xpPenalty: 0, purchasedIds: [], whereAccPenalty: 0, whenAccPenalty: 0 };
    setLocationName(null);
  }, [snapshot?.currentRoundIndex]);

  // Fetch all round results when session completes
  useEffect(() => {
    if (snapshot?.status === "SESSION_COMPLETE" && gameId && playerId && !allRoundResults) {
      fetch(`/api/compete/${gameId}/all-results?playerId=${playerId}`)
        .then(r => r.json())
        .then(data => setAllRoundResults(data.results ?? []))
        .catch(err => {
          console.error("[PracticeGamePage] Failed to fetch all round results:", err);
        });
    }
  }, [snapshot?.status, gameId, playerId, allRoundResults]);

  // Journey attempt resolution (HJ-BUILD-STAGERESULT-THRESHOLDGAUGE-011):
  // when a practice session completes, journey_playthroughs.session_id decides
  // whether it was a Journey attempt — the DB is the source of truth, never
  // sessionStorage. While the lookup/completion is pending a neutral loading
  // state renders so SessionComplete never flashes for a journey game.
  const runJourneyCompletion = useCallback(async (attempt: JourneyAttemptRef) => {
    if (journeyCompletingRef.current) return;
    journeyCompletingRef.current = true;
    setJourneyError(null);
    try {
      const result = await completeJourneyAttempt(attempt);
      clearActivePlaythrough(attempt.stageId);
      setJourneyResult(result);
      setJourneyPhase("done");
    } catch (err) {
      setJourneyError(err instanceof Error ? err.message : null);
      setJourneyPhase("failed");
    } finally {
      journeyCompletingRef.current = false;
    }
  }, []);

  const detectJourneyAndComplete = useCallback(async () => {
    if (!gameId || !playerId) return;
    setJourneyError(null);
    let attempt = journeyAttempt;
    if (!attempt) {
      try {
        attempt = await findJourneyAttemptForSession(gameId);
      } catch (err) {
        setJourneyError(err instanceof Error ? err.message : null);
        setJourneyPhase("failed");
        return;
      }
      if (!attempt) {
        setJourneyPhase("not-journey");
        return;
      }
      setJourneyAttempt(attempt);
    }
    await runJourneyCompletion(attempt);
  }, [gameId, playerId, journeyAttempt, runJourneyCompletion]);

  useEffect(() => {
    if (snapshot?.status !== "SESSION_COMPLETE") return;
    if (!gameId || !playerId) return;
    if (journeyLookupFiredRef.current) return;
    journeyLookupFiredRef.current = true;
    void detectJourneyAndComplete();
  }, [snapshot?.status, gameId, playerId, detectJourneyAndComplete]);

  // Fetch round results when entering ROUND_COMPLETE without results (e.g. after refresh).
  // Mirrors useCompeteSocket.ts:127-149 — the GET snapshot does not include results,
  // so a refresh leaves roundResults null and the leaderboard empty.
  useEffect(() => {
    if (snapshot?.status !== "ROUND_COMPLETE") return;
    if (roundResults !== null) return;
    if (!gameId) return;
    if (typeof snapshot.currentRoundIndex !== "number") return;

    let cancelled = false;
    fetch(`/api/compete/${gameId}/round/${snapshot.currentRoundIndex}/results?playerId=${playerId}`)
      .then(r => r.json())
      .then(data => {
        if (cancelled) return;
        if (Array.isArray(data.results)) {
          setRoundResults([...data.results].sort((a, b) => a.rank - b.rank));
        } else {
          setRoundResults([]);
        }
      })
      .catch(err => {
        if (cancelled) return;
        console.error("[PracticeGamePage] Failed to fetch round results on refresh:", err);
        setRoundResults([]);
      });
    return () => { cancelled = true };
  }, [snapshot?.status, snapshot?.currentRoundIndex, roundResults, gameId, playerId]);

  // Local UI-only timer derived from snapshot.roundEndsAt
  useEffect(() => {
    if (!snapshot || snapshot.status !== "ROUND_ACTIVE") {
      setTimeRemaining(null);
      return;
    }
    if (!snapshot.roundEndsAt || snapshot.config?.roundTimerSec === 0) {
      setTimeRemaining(null);
      return;
    }
    const tick = () => {
      setTimeRemaining(computeTimeRemaining(snapshot.roundEndsAt));
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [snapshot]);

  // Auto-submit on timer expiry
  useEffect(() => {
    if (timeRemaining !== 0) return;
    if (snapshot?.status !== "ROUND_ACTIVE") return;
    if (snapshot?.config?.roundTimerSec === 0) return;
    if (localSubmitted || autoSubmitFiredRef.current) return;
    if (!playerId) return;

    const capturedYear = guessYearRef.current;
    const capturedLat = guessLatRef.current;
    const capturedLng = guessLngRef.current;

    // Timer expiry must always submit — even with null values (no guess placed).
    // The server accepts null year/location and completes the round. Without this,
    // the round never ends when the player hasn't entered anything.
    autoSubmitFiredRef.current = true;
    submittedHintPenaltyRef.current = {
      accPenalty: hintResult.accPenalty,
      xpPenalty: hintResult.xpPenalty,
      purchasedIds: hintResult.purchasedIds,
      whereAccPenalty: hintResult.whereAccPenalty,
      whenAccPenalty: hintResult.whenAccPenalty,
    };
    setLocalSubmitted(true);
    setBusy(true);

    ;(async () => {
      try {
        const session = (await readSession())
          ?? (await supabaseBrowser.auth.getSession()).data.session;
        const accessToken = session?.access_token;
        if (!accessToken) throw new Error(t('not_authenticated'));

        const response = await fetch(`/api/practice/${gameId}/guess`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            playerId,
            roundIndex: snapshot.currentRoundIndex,
            year: capturedYear,
            lat: capturedLat,
            lng: capturedLng,
            hintsUsed: hintResult.purchasedIds,
          }),
        });

        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error ?? 'Failed to submit guess');
        }

        const data = await response.json();
        setSnapshot(data);
        if (data.results) {
          setRoundResults(data.results);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to submit guess');
        setLocalSubmitted(false);
        autoSubmitFiredRef.current = false;
      } finally {
        setBusy(false);
      }
    })();
  }, [timeRemaining, snapshot?.status, snapshot?.currentRoundIndex, playerId, hintResult, gameId, snapshot]);

  // Scroll to top when ROUND_COMPLETE loads
  useEffect(() => {
    if (snapshot?.status === "ROUND_COMPLETE") {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [snapshot?.status]);

  // Preload next round image when current round changes
  useEffect(() => {
    if (snapshot?.status !== "ROUND_ACTIVE" && snapshot?.status !== "ROUND_COMPLETE") return;
    const currentRoundIndex = snapshot.currentRoundIndex ?? 0;
    const nextRoundIndex = currentRoundIndex + 1;
    if (nextRoundIndex >= (snapshot.rounds?.length ?? 0)) return;
    const nextImageUrl = snapshot.rounds?.[nextRoundIndex]?.imageUrl;
    if (!nextImageUrl) return;
    const img = new Image();
    img.src = toProxiedImageUrl(nextImageUrl) ?? '';
  }, [snapshot?.currentRoundIndex, snapshot?.status, snapshot?.rounds]);

  // 10s escape hatch: if loading screen persists, surface a recovery button.
  useEffect(() => {
    const _loadTimer = setTimeout(() => setShowLoadingTimeout(true), 10_000)
    return () => clearTimeout(_loadTimer)
  }, [])

  const viewer = useMemo(() => {
    if (!snapshot || !playerId) return null;
    return snapshot.players.find((p) => p.playerId === playerId) ?? null;
  }, [snapshot, playerId]);

  const hasSubmitted = viewer?.hasSubmitted ?? false;
  const localPlayerAvatarUrl = snapshot?.players?.find(p => p.playerId === playerId)?.avatarUrl ?? null;

  const handleSetLocation = useCallback((location: { lat: number; lng: number }) => {
    guessLatRef.current = location.lat;
    guessLngRef.current = location.lng;
    setGuessLat(location.lat);
    setGuessLng(location.lng);
    const reverseGeocode = async (lat: number, lng: number) => {
      try {
        const res = await fetch(`/api/geocode/reverse?lat=${lat}&lon=${lng}&zoom=10`);
        if (!res.ok) throw new Error("Geocode failed");
        const data = await res.json();
        const addr = data.address ?? {};
        const primary =
          addr.city || addr.town || addr.village || addr.municipality ||
          addr.county || addr.state_district || addr.state || "";
        const country = addr.country || "";
        const name = primary && country
          ? `${primary}, ${country}`
          : primary || country || data.display_name?.split(",").slice(0, 2).join(",").trim() || "Unknown location";
        setLocationName(name);
      } catch {
        setLocationName(null);
      }
    };
    reverseGeocode(location.lat, location.lng);
  }, []);

  const handleSetYear = useCallback((year: number | null) => {
    guessYearRef.current = year;
    setGuessYear(year);
  }, []);

  const handleSubmitGuess = useCallback(() => {
    if (!snapshot || snapshot.status !== 'ROUND_ACTIVE') return;
    if (!playerId) return;
    if (guessYear === null || guessLat === null || guessLng === null) return;
    if (localSubmitted) return;

    submittedHintPenaltyRef.current = {
      accPenalty: hintResult.accPenalty,
      xpPenalty: hintResult.xpPenalty,
      purchasedIds: hintResult.purchasedIds,
      whereAccPenalty: hintResult.whereAccPenalty,
      whenAccPenalty: hintResult.whenAccPenalty,
    };
    setLocalSubmitted(true);
    setBusy(true);
    setError(null);

    ;(async () => {
      try {
        const session = (await readSession())
          ?? (await supabaseBrowser.auth.getSession()).data.session;
        const accessToken = session?.access_token;
        if (!accessToken) throw new Error(t('not_authenticated'));

        const response = await fetch(`/api/practice/${gameId}/guess`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            playerId,
            roundIndex: snapshot.currentRoundIndex,
            year: guessYear,
            lat: guessLat,
            lng: guessLng,
            hintsUsed: hintResult.purchasedIds,
          }),
        });

        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error ?? 'Failed to submit guess');
        }

        const data = await response.json();
        setSnapshot(data);
        if (data.results) {
          setRoundResults(data.results);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to submit guess');
        setLocalSubmitted(false);
      } finally {
        setBusy(false);
      }
    })();
  }, [snapshot, playerId, guessYear, guessLat, guessLng, localSubmitted, hintResult, gameId]);

  const handleAdvanceRound = useCallback(() => {
    if (!snapshot || !playerId) return;
    setBusy(true);
    setError(null);

    ;(async () => {
      try {
        const session = (await readSession())
          ?? (await supabaseBrowser.auth.getSession()).data.session;
        const accessToken = session?.access_token;
        if (!accessToken) throw new Error(t('not_authenticated'));

        const response = await fetch(`/api/practice/${gameId}/advance`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            playerId,
            roundIndex: snapshot.currentRoundIndex,
          }),
        });

        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error ?? 'Failed to advance round');
        }

        const data = await response.json();
        setSnapshot(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to advance round');
      } finally {
        setBusy(false);
      }
    })();
  }, [snapshot, playerId, gameId]);

  const handlePracticePlayAgain = useCallback(() => {
    if (!snapshot) return;
    setPracticeModalInitial({
      roundTimerSec: snapshot.config.roundTimerSec,
      selectedEras: snapshot.config.selectedEras,
      selectedRegions: snapshot.config.selectedRegions,
      yearMin: snapshot.config.yearMin,
      yearMax: snapshot.config.yearMax,
    });
    setPracticeModalOpen(true);
  }, [snapshot]);

  const handlePracticeModalStart = useCallback((settings: PracticeModalSettings) => {
    if (!playerId) return;
    savePracticeSettings(settings);
    setPracticeModalOpen(false);
    setPracticeCreating(true);
    ;(async () => {
      try {
        const session = (await readSession())
          ?? (await supabaseBrowser.auth.getSession()).data.session;
        const accessToken = session?.access_token;
        if (!accessToken) throw new Error(t('not_authenticated'));

        const response = await fetch('/api/practice/create', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            playerId,
            displayName: displayName ?? undefined,
            roundTimerSec: settings.roundTimerSec,
            selectedRegions: settings.selectedRegions,
            yearMin: settings.yearMin,
            yearMax: settings.yearMax,
          }),
        });

        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error ?? 'Failed to create practice session');
        }

        const data = await response.json();
        const newGameId = data.gameId;
        if (!newGameId) throw new Error('No gameId in response');
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(`gh_practice_game_${playerId}`, newGameId);
          } catch { /* storage unavailable */ }
        }
        router.push(`/practice/${newGameId}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to start practice');
      } finally {
        setPracticeCreating(false);
      }
    })();
  }, [playerId, displayName, router]);

  if (!gameId) return null;

  if (identityLoading || identityError || !snapshot) {
    return (
      <div className={pageStyles.loadingScreen}>
        <div className={pageStyles.loadingBg} aria-hidden="true" />
        <div className={pageStyles.loadingScrim} aria-hidden="true" />
        <div className={pageStyles.loadingContent}>
          <div className={pageStyles.loadingSpinner} />
          <span className={pageStyles.loadingLabel}>
            {identityError ? t('identity_error') : t('loading_game')}
          </span>
          {error && (
            <span className={pageStyles.loadingError}>{error}</span>
          )}
          {showLoadingTimeout && (
            <>
              <div className={resultStyles.loadingHint}>{t('taking_too_long')}</div>
              <button
                type="button"
                onClick={() => { forceClearAuthStorage(); window.location.href = '/'; }}
                className={resultStyles.escapeButton}
              >
                {t('clear_session_restart')}
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <main className={`app-shell ${pageStyles.pageShell}`}>
      {snapshot?.status === "ROUND_COMPLETE" && (
        <div className={pageStyles.notificationWrap}>
          <NotificationBell onlyShowWhenUnread />
        </div>
      )}
      {snapshot?.status === "SESSION_COMPLETE" && (
        <>
          <TopBar
            accuracy={topbarAccuracy}
            xp={topbarXp}
            avatarUrl={topbarAvatarUrl}
            initials={topbarInitials}
            onAvatarClick={() => setShowNavModal(true)}
          />
          <NavModal
            isOpen={showNavModal}
            onClose={() => setShowNavModal(false)}
            avatarUrl={topbarAvatarUrl}
            initials={topbarInitials}
            displayName={displayName ?? ""}
          />
        </>
      )}
      <div className={pageStyles.bgImage} />
      <div className={pageStyles.bgScrim} />
      {localSubmitted && snapshot?.status === 'ROUND_ACTIVE' && (
        <div className={pageStyles.submitOverlay}>
          <div className={pageStyles.submitOverlayCard}>
            <p className={pageStyles.submitOverlayTitle}>{t('guess_submitted')}</p>
            <div className={pageStyles.submitOverlayValues}>
              <div className={pageStyles.submitOverlayRow}>
                <span className={pageStyles.submitOverlayLabel}>{t('your_location')}</span>
                <span className={pageStyles.submitOverlayValue}>
                  {locationName ?? (guessLat !== null && guessLng !== null
                    ? `${guessLat.toFixed(2)}, ${guessLng.toFixed(2)}`
                    : '—')}
                </span>
              </div>
              <div className={pageStyles.submitOverlayRow}>
                <span className={pageStyles.submitOverlayLabel}>{t('your_year')}</span>
                <span className={pageStyles.submitOverlayValue}>
                  {guessYear !== null ? guessYear : '—'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
      <div className={pageStyles.pageContent}>
        <div className="shell-grid">
          {snapshot.status === "ROUND_ACTIVE" ? (
            <RoundActiveSection
              snapshot={snapshot}
              playerId={playerId}
              timeRemaining={timeRemaining}
              guessYear={guessYear}
              guessLat={guessLat}
              guessLng={guessLng}
              hasSubmitted={hasSubmitted}
              localSubmitted={localSubmitted}
              busy={busy}
              onSetLocation={handleSetLocation}
              onSetYear={handleSetYear}
              onSubmit={handleSubmitGuess}
              onOpenHints={() => setHintModalOpen(true)}
              hintsUsedCount={hintResult.purchasedIds.length}
              guessYearRef={guessYearRef}
              viewer={viewer}
              localPlayerAvatarUrl={localPlayerAvatarUrl}
              locationName={locationName}
            />
          ) : null}

          {snapshot.status === "ROUND_COMPLETE" ? (
            <RoundCompleteSection
              snapshot={snapshot}
              roundResults={roundResults}
              playerId={playerId}
              guessLat={guessLat}
              guessLng={guessLng}
              submittedHintPenaltyRef={submittedHintPenaltyRef}
              whereLbExpanded={whereLbExpanded}
              setWhereLbExpanded={setWhereLbExpanded}
              whenLbExpanded={whenLbExpanded}
              setWhenLbExpanded={setWhenLbExpanded}
              whereCluesExpanded={whereCluesExpanded}
              setWhereCluesExpanded={setWhereCluesExpanded}
              whenCluesExpanded={whenCluesExpanded}
              setWhenCluesExpanded={setWhenCluesExpanded}
              resultSecsLeft={null}
              onAdvanceRound={handleAdvanceRound}
              busy={busy}
              // Practice has no WebSocket connection — always treated as "OPEN" so the connection guard (added for Compete/Relax) never blocks Practice's Next button.
              connectionState="OPEN"
            />
          ) : null}

          {snapshot.status === "SESSION_COMPLETE" ? (
            journeyPhase === "done" && journeyResult ? (
              <SessionComplete
                snapshot={snapshot}
                playerId={playerId}
                allRoundResults={allRoundResults}
                onPlayAgain={handlePracticePlayAgain}
                journeyResult={journeyResult}
                sendMessage={(msg) => {
                  const newGameId = (msg as { newGameId?: string }).newGameId;
                  if (newGameId) {
                    router.push(`/practice/${newGameId}`);
                  } else {
                    router.push('/home');
                  }
                }}
              />
            ) : journeyPhase === "failed" ? (
              <div className={resultStyles.errorCard}>
                <p className={resultStyles.errorText} role="alert">
                  {tJourney("result_completion_error")}
                </p>
                {journeyError && (
                  <p className={resultStyles.errorDetail}>{journeyError}</p>
                )}
                <div className={resultStyles.errorActions}>
                  <button
                    type="button"
                    className={resultStyles.primaryButton}
                    onClick={() => void detectJourneyAndComplete()}
                  >
                    {tJourney("result_retry_completion")}
                  </button>
                  <button
                    type="button"
                    className={resultStyles.secondaryButton}
                    onClick={() => router.push("/journey")}
                  >
                    {tJourney("result_stages_button")}
                  </button>
                </div>
              </div>
            ) : journeyPhase === "not-journey" ? (
              <SessionComplete
                snapshot={snapshot}
                playerId={playerId}
                allRoundResults={allRoundResults}
                onPlayAgain={handlePracticePlayAgain}
                sendMessage={(msg) => {
                  const newGameId = (msg as { newGameId?: string }).newGameId;
                  if (newGameId) {
                    router.push(`/practice/${newGameId}`);
                  } else {
                    router.push('/home');
                  }
                }}
              />
            ) : (
              <div className={pageStyles.loadingScreen}>
                <div className={pageStyles.loadingBg} aria-hidden="true" />
                <div className={pageStyles.loadingScrim} aria-hidden="true" />
                <div className={pageStyles.loadingContent}>
                  <div className={pageStyles.loadingSpinner} />
                  <span className={pageStyles.loadingLabel}>{t('loading_game')}</span>
                </div>
              </div>
            )
          ) : null}
        </div>

        {snapshot.status === "SESSION_COMPLETE" && <AiContentNotice />}

        <HintModal
          hints={snapshot?.rounds?.[snapshot.currentRoundIndex]?.hints ?? []}
          isOpen={hintModalOpen}
          purchasedIds={hintResult.purchasedIds}
          costLabelMode="upto"
          onClose={(result: HintPurchaseResult) => {
            setHintResult(result);
            setHintModalOpen(false);
          }}
        />
      </div>
      <PracticeSettingsModal
        isOpen={practiceModalOpen}
        onClose={() => setPracticeModalOpen(false)}
        onStart={handlePracticeModalStart}
        initialSettings={practiceModalInitial}
        busy={practiceCreating}
      />
    </main>
  );
}
