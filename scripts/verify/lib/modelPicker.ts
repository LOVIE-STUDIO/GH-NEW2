import {
  callOpenRouter,
  catalogFreeCandidate,
  providerPrefix,
  type OpenRouterCatalogModel,
} from "./openrouter";

export const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";

export type ModelPreflightEvidence = {
  model: string;
  family: string;
  ok: boolean;
  status: number;
  error_class: string | null;
  supports_json: boolean;
};

export type PickedVerifyModels = {
  a: OpenRouterCatalogModel;
  b: OpenRouterCatalogModel;
  c: OpenRouterCatalogModel | null;
  evidence: ModelPreflightEvidence[];
  candidate_count: number;
};

export function supportsResponseJson(model: OpenRouterCatalogModel): boolean {
  return Array.isArray(model.supported_parameters) && model.supported_parameters.includes("response_format");
}

export function freeCatalogCandidates(rows: unknown): OpenRouterCatalogModel[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row): row is OpenRouterCatalogModel => row !== null && typeof row === "object" && typeof (row as { id?: unknown }).id === "string")
    .filter(catalogFreeCandidate)
    .sort((a, b) => {
      const json = Number(supportsResponseJson(b)) - Number(supportsResponseJson(a));
      if (json !== 0) return json;
      return Number(b.context_length ?? 0) - Number(a.context_length ?? 0) || a.id.localeCompare(b.id);
    });
}

export async function fetchModelCatalog(apiKey: string, fetchImpl: typeof fetch = fetch): Promise<OpenRouterCatalogModel[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetchImpl(OPENROUTER_MODELS_URL, {
      headers: { Authorization: `Bearer ${apiKey}`, "X-Title": "GH-verify" },
      signal: controller.signal,
    });
    if (!response.ok) return [];
    const body = await response.json().catch(() => null);
    return freeCatalogCandidates(body && typeof body === "object" ? (body as { data?: unknown }).data : []);
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function pickVerifyModels(input: {
  apiKey: string;
  fetchImpl?: typeof fetch;
  maxPreflights?: number;
}): Promise<PickedVerifyModels | null> {
  const catalog = await fetchModelCatalog(input.apiKey, input.fetchImpl);
  const evidence: ModelPreflightEvidence[] = [];
  const chosen: OpenRouterCatalogModel[] = [];
  const families = new Set<string>();
  let preflights = 0;

  for (const model of catalog) {
    if (chosen.length >= 3 || preflights >= (input.maxPreflights ?? 12)) break;
    const family = providerPrefix(model.id);
    if (families.has(family)) continue;
    preflights += 1;
    const result = await callOpenRouter({
      apiKey: input.apiKey,
      catalogModel: model,
      messages: [{ role: "user", content: "hi" }],
      maxTokens: 1,
      fetchImpl: input.fetchImpl,
    });
    evidence.push({
      model: model.id,
      family,
      ok: result.ok,
      status: result.status,
      error_class: result.error_class,
      supports_json: supportsResponseJson(model),
    });
    if (result.ok) {
      chosen.push(model);
      families.add(family);
    }
  }

  if (chosen.length < 2) return null;
  return {
    a: chosen[0],
    b: chosen[1],
    c: chosen.length >= 3 ? chosen[2] : null,
    evidence,
    candidate_count: catalog.length,
  };
}
