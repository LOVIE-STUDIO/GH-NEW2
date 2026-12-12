export type HintCostLabelMode = "legacy" | "upto";

export function formatHintCostLabel(
  cost: number,
  mode: HintCostLabelMode,
  discounted: boolean,
  upToLabel = "up to"
): string {
  const exact = `−${cost}%`;
  return mode === "upto" && discounted ? `${upToLabel} ${exact}` : exact;
}
