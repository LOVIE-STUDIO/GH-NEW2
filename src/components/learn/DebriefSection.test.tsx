import { describe, expect, it, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

import { DebriefSection } from "./DebriefSection";
import type { EventDebrief } from "@/core/learnTypes";

const baseDebrief: EventDebrief = {
  analysis: {
    yearErrorSigned: 12,
    direction: "later",
    distanceKm: 1400,
    compass: "west",
    sameCentury: true,
    sameDecade: false,
    sameContinent: "unknown",
    yearAccuracy: 70,
    locationAccuracy: 40,
    finalYearAccuracy: 70,
    finalLocationAccuracy: 40,
  },
  hints: [
    {
      id: "h1",
      tier: 1,
      type: "when",
      content: "century hint",
      used: false,
      penaltyRate: 30,
      coverage: "already_covered",
      breakEvenAccuracy: 55,
    },
  ],
  others: { sampleSize: 10, medianYearError: 8, medianDistanceKm: 900 },
  ai: [
    {
      modelDisplayName: "Model A",
      guessYear: 1900,
      distanceKm: 50,
      yearDiff: 4,
      hintsOff: true,
      reasoning: "AI reasoning",
    },
  ],
  aiDifficulty: 6.5,
};

function renderSection(debrief: EventDebrief | null | undefined) {
  return render(
    <DebriefSection
      debrief={debrief}
      yearItems={["year clue"]}
      locationItems={["location clue"]}
      yearLabel={(year) => String(year)}
      distanceUnit="km"
    />
  );
}

afterEach(() => cleanup());

describe("DebriefSection", () => {
  it("renders nothing without a debrief block", () => {
    const { container } = renderSection(null);
    expect(container.firstChild).toBeNull();
  });

  it("renders analysis, hints, look-for clues, others and AI content", () => {
    renderSection(baseDebrief);
    expect(screen.getByText("debrief_how_you_did")).toBeTruthy();
    expect(screen.getByText("debrief_hints_title")).toBeTruthy();
    expect(screen.getByText("debrief_look_title")).toBeTruthy();
    expect(screen.getByText("debrief_others_title")).toBeTruthy();
    expect(screen.getByText("debrief_ai_card_label")).toBeTruthy();
  });

  it("renders the personal sections without AI or others content", () => {
    renderSection({ ...baseDebrief, others: null, ai: null, aiDifficulty: null });
    expect(screen.getByText("debrief_how_you_did")).toBeTruthy();
    expect(screen.queryByText("debrief_others_title")).toBeNull();
  });
});
