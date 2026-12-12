import { describe, expect, it } from "vitest";
import { groupVerifyCells, selectCellRoundRobin, verifyCellKey, type VerifySelectionCandidate } from "./verifySelect";
import {
  assertFreeModel,
  assertNoForbiddenModelParameters,
  assertWithinCallCaps,
  buildChatBody,
  costFromResponse,
  effectiveDailyCapCalls,
  haltReasonForResponse,
} from "../../scripts/verify/lib/openrouter";

function candidate(event_id: string, event_year: number, continent: string, fact_check_count: number): VerifySelectionCandidate {
  return { event_id, event_year, continent, fact_check_count };
}

describe("verifySelect cell round-robin", () => {
  const rows = [
    candidate("e1", 1066, "Europe", 0),
    candidate("e2", 1067, "Europe", 0),
    candidate("e3", 1879, "Africa", 0),
    candidate("e4", 1868, "Asia", 2),
    candidate("e5", 1968, "Asia", 0),
  ];

  it("groups cells by era and continent with summed existing checks", () => {
    const cells = groupVerifyCells(rows);
    expect(cells[0].fact_check_count).toBe(0);
    expect(verifyCellKey(1066, "Europe")).toBe("1000-1499|Europe");
    expect(cells.find((cell) => cell.key === "1800-1899|Asia")?.fact_check_count).toBe(2);
  });

  it("cycles across non-empty cells and samples inside each cell", () => {
    const selected = selectCellRoundRobin(rows, 4, () => 0);
    expect(selected.map((row) => row.event_id)).toEqual(["e1", "e3", "e5", "e2"]);
    expect(new Set(selected.map((row) => row.event_id)).size).toBe(4);
  });

  it("orders least-checked cells before more-checked cells", () => {
    const selected = selectCellRoundRobin(rows, 3, () => 0);
    expect(selected.map((row) => row.event_id)).not.toContain("e4");
  });
});

describe("verify caps, halt latch, and free-only guards", () => {
  it("enforces run and daily call caps", () => {
    expect(() => assertWithinCallCaps({ runCalls: 59, dailyCalls: 100, runCapCalls: 60, dailyCapCalls: 300 })).not.toThrow();
    expect(() => assertWithinCallCaps({ runCalls: 60, dailyCalls: 100, runCapCalls: 60, dailyCapCalls: 300 })).toThrow("run_call_cap");
    expect(() => assertWithinCallCaps({ runCalls: 1, dailyCalls: 300, runCapCalls: 60, dailyCapCalls: 300 })).toThrow("daily_call_cap");
  });

  it("clamps the daily cap to 25 when the credit total is below the high free tier", () => {
    expect(effectiveDailyCapCalls(300, 30)).toBe(300);
    expect(effectiveDailyCapCalls(300, 9)).toBe(25);
    expect(effectiveDailyCapCalls(10, 9)).toBe(10);
  });

  it("detects the nonzero-cost halt latch", () => {
    expect(costFromResponse({ usage: { cost: 0 } })).toBe(0);
    expect(haltReasonForResponse(200, { usage: { cost: 0.00001 } })).toBe("nonzero_cost");
    expect(haltReasonForResponse(403, { error: { message: "key limit reached" } })).toBe("key_limit");
  });

  it("refuses a slug without the free suffix", () => {
    expect(() => assertFreeModel({ id: "example/model", pricing: { prompt: "0", completion: "0" } })).toThrow("paid_model_refused");
  });

  it("refuses a free-looking slug with non-zero live pricing", () => {
    expect(() => assertFreeModel({ id: "example/model:free", pricing: { prompt: "0.0001", completion: "0" } })).toThrow("nonzero_price_refused");
  });

  it("refuses requests containing tools, plugins, web search, or provider routing", () => {
    for (const key of ["tools", "plugins", "web_search", "provider"]) {
      expect(() => assertNoForbiddenModelParameters({ [key]: [] })).toThrow(`forbidden_parameter_${key}`);
    }
  });

  it("negative control: a violating request fixture is rejected while the real builder is clean", () => {
    expect(() => assertNoForbiddenModelParameters({ model: "example/model:free", plugins: [{ id: "web" }] })).toThrow("forbidden_parameter_plugins");
    const body = buildChatBody({ model: "example/model:free", messages: [{ role: "user", content: "hi" }], maxTokens: 2000, json: true });
    expect(body).not.toHaveProperty("tools");
    expect(body).not.toHaveProperty("plugins");
    expect(body).not.toHaveProperty("web_search");
    expect(body).not.toHaveProperty("provider");
    expect(body.max_tokens).toBe(1500);
    expect(body.temperature).toBe(0);
  });
});
