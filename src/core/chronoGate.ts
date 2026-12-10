// EDQ-BUILD-NEWEVENTPIPE-1210-973 — pure chrono corroboration gate.
import type { ChronoCategory, ChronoFinding } from "./imageChrono";

export type ChronoModelAudit = {
  modelId: string;
  playerId?: string | null;
  findings: ChronoFinding[];
  costUsd?: number | null;
  error?: string | null;
};

export type ChronoGateDecision = {
  held: boolean;
  heldCategories: ChronoCategory[];
  clean: boolean;
  independentModelCount: number;
  reasons: string[];
};

export function decideChronoGate(audits: readonly ChronoModelAudit[]): ChronoGateDecision {
  const successful = audits.filter((a) => !a.error);
  const byCategory = new Map<ChronoCategory, Set<string>>();
  for (const audit of successful) {
    for (const finding of audit.findings) {
      if (!byCategory.has(finding.element_category)) byCategory.set(finding.element_category, new Set());
      byCategory.get(finding.element_category)!.add(audit.modelId);
    }
  }
  const heldCategories = [...byCategory.entries()]
    .filter(([, models]) => models.size >= 2)
    .map(([category]) => category)
    .sort();
  const reasons: string[] = [];
  if (successful.length < 2) reasons.push(`chrono_independent_models_${successful.length}_below_2`);
  for (const category of heldCategories) reasons.push(`chrono_hold:${category}`);
  return {
    held: heldCategories.length > 0,
    heldCategories,
    clean: successful.length >= 2 && heldCategories.length === 0,
    independentModelCount: successful.length,
    reasons,
  };
}

export function chronoNegativeAppend(negativePrompt: string, categories: readonly string[]): string {
  const base = negativePrompt.trim();
  const additions = categories
    .map((c) => c.replace(/_/g, " ").trim())
    .filter((c) => c.length > 0 && !base.toLowerCase().includes(c.toLowerCase()));
  if (!additions.length) return base;
  return `${base}, anachronistic ${additions.join(", anachronistic ")}`;
}
