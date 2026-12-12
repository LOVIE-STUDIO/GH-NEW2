import { eraForYear, type EraBucket } from "./factLock";

export type VerifySelectionCandidate = {
  event_id: string;
  event_year: number;
  continent: string | null;
  fact_check_count: number;
};

export type VerifySelectionCell = {
  key: string;
  era: EraBucket;
  continent: string;
  fact_check_count: number;
  candidates: VerifySelectionCandidate[];
};

export function verifyCellKey(eventYear: number, continent: string | null): string {
  const cellContinent = continent && continent.trim() !== "" ? continent.trim() : "unknown";
  return `${eraForYear(eventYear)}|${cellContinent}`;
}

export function groupVerifyCells(candidates: readonly VerifySelectionCandidate[]): VerifySelectionCell[] {
  const cells = new Map<string, VerifySelectionCell>();
  for (const candidate of candidates) {
    const key = verifyCellKey(candidate.event_year, candidate.continent);
    const existing = cells.get(key);
    if (existing) {
      existing.candidates.push(candidate);
      existing.fact_check_count += Math.max(0, Math.floor(candidate.fact_check_count));
    } else {
      const [era, continent] = key.split("|");
      cells.set(key, {
        key,
        era: era as EraBucket,
        continent,
        fact_check_count: Math.max(0, Math.floor(candidate.fact_check_count)),
        candidates: [candidate],
      });
    }
  }
  return [...cells.values()].sort((a, b) => a.fact_check_count - b.fact_check_count || a.key.localeCompare(b.key));
}

export function selectCellRoundRobin(
  candidates: readonly VerifySelectionCandidate[],
  limit: number,
  random: () => number = Math.random,
): VerifySelectionCandidate[] {
  const maxItems = Math.max(0, Math.floor(limit));
  if (maxItems === 0) return [];
  const cells = groupVerifyCells(candidates).map((cell) => ({
    key: cell.key,
    fact_check_count: cell.fact_check_count,
    queue: [...cell.candidates],
  }));
  const selected: VerifySelectionCandidate[] = [];
  while (selected.length < maxItems) {
    const nonEmpty = cells.filter((cell) => cell.queue.length > 0);
    if (nonEmpty.length === 0) break;
    const fewestChecks = Math.min(...nonEmpty.map((cell) => cell.fact_check_count));
    let pickedInRound = false;
    for (const cell of nonEmpty.filter((row) => row.fact_check_count === fewestChecks)) {
      if (selected.length >= maxItems) break;
      const index = Math.min(cell.queue.length - 1, Math.floor(random() * cell.queue.length));
      const [picked] = cell.queue.splice(index, 1);
      selected.push(picked);
      pickedInRound = true;
    }
    if (!pickedInRound) break;
  }
  return selected;
}
