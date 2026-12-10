// EDQ-BUILD-ADMINGEN-1122-815 — shared prompt template for the admin image
// generator. ONE style for ALL eras (CTO ruling): documentary-photograph
// wording with era-appropriate lighting/clothing/signage constraints.
// Pure module — no I/O, safe to import from client and server code.

export const GENERATOR_POSITIVE_TEMPLATE =
  "Documentary photograph of {title}, {year}, {location}. " +
  "Photorealistic documentary style, accurate shadows and era-appropriate lighting for the period. " +
  "Historically accurate clothing, architecture, objects and technology for {year}; " +
  "natural expressions; consistent perspective; no digital artifacts. " +
  "No readable text, signage, logos, flags or insignia unless explicitly evidenced.";

export const GENERATOR_NEGATIVE_TEMPLATE =
  "readable text, signage, logos, flags, insignia, watermark, signature, modern objects, " +
  "anachronistic clothing, vehicles, architecture or technology, plastic skin, oversaturated colors, " +
  "cartoon, painting, illustration, collage, multiple scenes, frame, border";

/** Signed integer year -> prompt text: negative years render as "N BCE". */
export function formatPromptYear(year: number | null | undefined): string {
  if (year === null || year === undefined || !Number.isFinite(year)) {
    return "an unknown year";
  }
  const y = Math.trunc(year);
  return y < 0 ? `${-y} BCE` : String(y);
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(title|year|location)\}/g, (m, key: string) => {
    const v = values[key];
    return v !== undefined && v.length > 0 ? v : m;
  });
}

/**
 * Builds the positive prompt from the shared template. Missing title /
 * year / location leave the {placeholder} literally in place so the admin
 * sees exactly what will be sent (the textarea stays editable).
 */
export function buildGeneratorPrompt(input: {
  title?: string | null;
  year?: number | null;
  location?: string | null;
}): string {
  return fill(GENERATOR_POSITIVE_TEMPLATE, {
    title: input.title?.trim() ?? "",
    year: formatPromptYear(input.year),
    location: input.location?.trim() ?? "",
  });
}

/** Negative prompt is template-fixed for every generation (no placeholders). */
export function buildGeneratorNegativePrompt(): string {
  return GENERATOR_NEGATIVE_TEMPLATE;
}
