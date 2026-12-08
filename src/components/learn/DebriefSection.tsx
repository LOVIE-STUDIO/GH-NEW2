"use client";

import { useTranslations } from "next-intl";
import { formatDistance, type DistanceUnit } from "@/lib/distance";
import type {
  DebriefCompassDirection,
  DebriefHintReview,
  EventDebrief,
} from "@/core/learnTypes";
import styles from "./DebriefSection.module.css";

type DebriefSectionProps = {
  debrief: EventDebrief | null | undefined;
  yearItems: string[];
  locationItems: string[];
  yearLabel: (year: number) => string;
  distanceUnit: DistanceUnit;
};

function hintLabel(
  hint: DebriefHintReview,
  t: (key: string) => string
): string {
  if (hint.type === "when") {
    if (hint.tier === 1) return t("hint_century");
    if (hint.tier === 2) return t("hint_historical_event");
    if (hint.tier === 3) return t("hint_decade");
    if (hint.tier === 4) return t("hint_contemporary_event");
    if (hint.tier === 5) return t("hint_visual_clues");
  }
  if (hint.type === "where") {
    if (hint.tier === 1) return t("hint_continent");
    if (hint.tier === 2) return t("hint_remote_landmark");
    if (hint.tier === 3) return t("hint_region");
    if (hint.tier === 4) return t("hint_nearby_landmark");
    if (hint.tier === 5) return t("hint_visual_clues");
  }
  return t("hint_label_default");
}

function compassKey(direction: DebriefCompassDirection): string {
  return `debrief_compass_${direction.replace("-", "_")}`;
}

export function DebriefSection({
  debrief,
  yearItems,
  locationItems,
  yearLabel,
  distanceUnit,
}: DebriefSectionProps) {
  const t = useTranslations("game");
  const tNotice = useTranslations("aiNotice");

  if (!debrief) return null;

  const analysis = debrief.analysis;
  const ai = debrief.ai ?? [];
  const hasOthersBlock =
    debrief.others !== null || ai.length > 0 || debrief.aiDifficulty !== null;
  const firstAiReasoning = ai[0]?.reasoning ?? null;

  return (
    <div className={styles.root}>
      {analysis ? (
        <section className={`${styles.card} ${styles.cardHow}`}>
          <h3 className={styles.cardTitle}>{t("debrief_how_you_did")}</h3>
          <p className={styles.primaryLine}>
            {analysis.direction === "exact"
              ? t("debrief_year_exact")
              : analysis.direction === "later"
                ? t("debrief_year_later", { years: Math.abs(analysis.yearErrorSigned) })
                : t("debrief_year_earlier", { years: Math.abs(analysis.yearErrorSigned) })}
          </p>
          <p className={styles.primaryLine}>
            {analysis.compass
              ? t("debrief_distance_compass", {
                  distance: formatDistance(analysis.distanceKm, distanceUnit),
                  direction: t(compassKey(analysis.compass)),
                })
              : t("debrief_distance_exact")}
          </p>
          <div className={styles.chipRow} aria-label={t("debrief_fact_match_label")}>
            <span className={analysis.sameCentury ? styles.chipHit : styles.chipMiss}>
              {analysis.sameCentury ? t("debrief_same_century") : t("debrief_missed_century")}
            </span>
            <span className={analysis.sameDecade ? styles.chipHit : styles.chipMiss}>
              {analysis.sameDecade ? t("debrief_same_decade") : t("debrief_missed_decade")}
            </span>
            <span className={analysis.sameContinent === true ? styles.chipHit : analysis.sameContinent === false ? styles.chipMiss : styles.chipUnknown}>
              {analysis.sameContinent === "unknown"
                ? t("debrief_cant_tell")
                : analysis.sameContinent
                  ? t("debrief_same_continent")
                  : t("debrief_missed_continent")}
            </span>
          </div>
          <p className={styles.neutral}>{t("debrief_how_summary")}</p>
        </section>
      ) : null}

      {debrief.hints.length > 0 ? (
        <details className={styles.details}>
          <summary className={styles.summary}>{t("debrief_hints_title")}</summary>
          <div className={styles.detailsBody}>
            {debrief.hints.map((hint) => (
              <article key={hint.id} className={styles.hintRow}>
                <div className={styles.hintHead}>
                  <span className={styles.hintLabel}>{hintLabel(hint, t)}</span>
                  <span className={hint.used ? styles.usedPill : styles.unusedPill}>
                    {hint.used ? t("debrief_hint_used") : t("debrief_hint_unused")}
                  </span>
                  <span className={styles.penaltyPill}>
                    {t("debrief_hint_penalty", { rate: hint.penaltyRate })}
                  </span>
                </div>
                <p className={styles.hintText}>{hint.content}</p>
                <p className={styles.coverage}>{t(`debrief_coverage_${hint.coverage === "n/a" ? "na" : hint.coverage}`)}</p>
                {hint.breakEvenAccuracy !== null ? (
                  <p className={styles.breakEven}>
                    {t("debrief_breakeven", { accuracy: hint.breakEvenAccuracy })}
                  </p>
                ) : null}
              </article>
            ))}
            <p className={styles.aiNotice}>{tNotice("short")}</p>
          </div>
        </details>
      ) : null}

      {yearItems.length > 0 || locationItems.length > 0 || firstAiReasoning ? (
        <section className={`${styles.card} ${styles.cardLook}`}>
          <h3 className={styles.cardTitle}>{t("debrief_look_title")}</h3>
          {yearItems.length > 0 ? (
            <div className={styles.lookGroup}>
              <h4 className={styles.lookLabel}>{t("learn_find_year")}</h4>
              <ul className={styles.lookList}>
                {yearItems.map((item, index) => (
                  <li key={`year-${index}`}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {locationItems.length > 0 ? (
            <div className={styles.lookGroup}>
              <h4 className={styles.lookLabel}>{t("learn_find_location")}</h4>
              <ul className={styles.lookList}>
                {locationItems.map((item, index) => (
                  <li key={`location-${index}`}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {firstAiReasoning ? (
            <div className={styles.aiReasoning}>
              <h4 className={styles.lookLabel}>{t("debrief_ai_reasoning_intro")}</h4>
              <p>{firstAiReasoning}</p>
            </div>
          ) : null}
          <p className={styles.aiNotice}>{tNotice("short")}</p>
        </section>
      ) : null}

      {hasOthersBlock ? (
        <details className={styles.details}>
          <summary className={styles.summary}>{t("debrief_others_title")}</summary>
          <div className={styles.detailsBody}>
            {debrief.others ? (
              <p className={styles.primaryLine}>
                {t("debrief_others_summary", {
                  years: debrief.others.medianYearError,
                  distance: formatDistance(debrief.others.medianDistanceKm, distanceUnit),
                })}
              </p>
            ) : (
              <p className={styles.neutral}>{t("debrief_others_not_enough")}</p>
            )}
            {debrief.aiDifficulty !== null ? (
              <p className={styles.neutral}>
                {t("debrief_ai_difficulty", { score: debrief.aiDifficulty.toFixed(1) })}
              </p>
            ) : null}
            {ai.map((play) => (
              <article key={`${play.modelDisplayName}-${play.guessYear}-${play.distanceKm}`} className={styles.aiCard}>
                <h4 className={styles.aiTitle}>{play.modelDisplayName}</h4>
                <p className={styles.primaryLine}>
                  {t("debrief_ai_guess", {
                    year: play.guessYear === null ? "—" : yearLabel(play.guessYear),
                    distance: formatDistance(play.distanceKm, distanceUnit),
                    years: play.yearDiff ?? "—",
                  })}
                </p>
                <p className={styles.neutral}>
                  {play.hintsOff ? t("debrief_ai_hints_off") : t("debrief_ai_hints_on")}
                </p>
                <p className={styles.aiLabel}>{t("debrief_ai_card_label")}</p>
                <p className={styles.hintText}>{play.reasoning}</p>
              </article>
            ))}
            {ai.length > 0 ? <p className={styles.aiNotice}>{tNotice("short")}</p> : null}
          </div>
        </details>
      ) : null}
    </div>
  );
}
