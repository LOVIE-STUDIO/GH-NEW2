export const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
export const OPENROUTER_RATE_PER_MINUTE = 15;
export const OPENROUTER_CALL_TIMEOUT_MS = 60_000;
export const OPENROUTER_MAX_TOKENS = 1500;

export type OpenRouterCatalogModel = {
  id: string;
  context_length?: number;
  pricing?: { prompt?: unknown; completion?: unknown } | null;
  supported_parameters?: unknown;
  architecture?: { input_modalities?: unknown; output_modalities?: unknown } | null;
};

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type OpenRouterCallResult = {
  ok: boolean;
  status: number;
  text: string;
  cost_usd: number;
  latency_ms: number;
  error_class: string | null;
  halt_reason: string | null;
  defer: boolean;
};

const openrouterRequestTimes: number[] = [];

export function resetOpenRouterRateLimiter(): void {
  openrouterRequestTimes.length = 0;
}

export async function waitForOpenRouterSlot(now = Date.now()): Promise<void> {
  const windowStart = now - 60_000;
  while (openrouterRequestTimes.length > 0 && openrouterRequestTimes[0] <= windowStart) openrouterRequestTimes.shift();
  if (openrouterRequestTimes.length >= OPENROUTER_RATE_PER_MINUTE) {
    const wait = Math.max(1, openrouterRequestTimes[0] + 60_000 - now);
    await new Promise((resolve) => setTimeout(resolve, wait));
    return waitForOpenRouterSlot(Date.now());
  }
  openrouterRequestTimes.push(now);
}

export class ModelCircuitBreakers {
  private failures = new Map<string, number>();

  isOpen(model: string): boolean {
    return (this.failures.get(model) ?? 0) >= 3;
  }

  recordSuccess(model: string): void {
    this.failures.set(model, 0);
  }

  recordFailure(model: string): void {
    this.failures.set(model, (this.failures.get(model) ?? 0) + 1);
  }

  consecutiveFailures(model: string): number {
    return this.failures.get(model) ?? 0;
  }
}

export function providerPrefix(slug: string): string {
  const slash = slug.indexOf("/");
  return slash > 0 ? slug.slice(0, slash) : slug;
}

function priceIsZero(value: unknown): boolean {
  return value === 0 || value === "0" || value === "0.0" || value === "0.00";
}

export function catalogFreeCandidate(model: OpenRouterCatalogModel): boolean {
  const input = model.architecture?.input_modalities;
  const output = model.architecture?.output_modalities;
  const textOnly =
    Array.isArray(input) && input.length > 0 && input.every((modality) => modality === "text") &&
    Array.isArray(output) && output.length > 0 && output.every((modality) => modality === "text");
  return (
    typeof model.id === "string" &&
    model.id.endsWith(":free") &&
    priceIsZero(model.pricing?.prompt) &&
    priceIsZero(model.pricing?.completion) &&
    Number(model.context_length ?? 0) >= 32_000 &&
    textOnly
  );
}

export function assertFreeModel(model: OpenRouterCatalogModel, allowPaid = false): void {
  if (!allowPaid && !model.id.endsWith(":free")) throw new Error("paid_model_refused");
  if (!allowPaid && (!priceIsZero(model.pricing?.prompt) || !priceIsZero(model.pricing?.completion))) {
    throw new Error("nonzero_price_refused");
  }
}

export function assertNoForbiddenModelParameters(body: Record<string, unknown>): void {
  for (const key of ["tools", "plugins", "web_search", "provider"]) {
    if (key in body) throw new Error(`forbidden_parameter_${key}`);
  }
}

export function buildChatBody(input: {
  model: string;
  messages: ChatMessage[];
  maxTokens: number;
  json?: boolean;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: input.model,
    messages: input.messages,
    temperature: 0,
    max_tokens: Math.min(Math.max(1, Math.floor(input.maxTokens)), OPENROUTER_MAX_TOKENS),
  };
  if (input.json) body.response_format = { type: "json_object" };
  assertNoForbiddenModelParameters(body);
  return body;
}

function numericCost(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

export function costFromResponse(body: unknown): number {
  if (!body || typeof body !== "object") return 0;
  const row = body as Record<string, unknown>;
  const usage = row.usage && typeof row.usage === "object" ? (row.usage as Record<string, unknown>) : {};
  for (const value of [usage.cost, usage.total_cost, row.cost]) {
    const cost = numericCost(value);
    if (cost !== null) return cost;
  }
  return 0;
}

function errorMessage(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const err = (body as Record<string, unknown>).error;
  if (!err || typeof err !== "object") return "";
  const message = (err as Record<string, unknown>).message;
  return typeof message === "string" ? message : "";
}

export function haltReasonForResponse(status: number, body: unknown): string | null {
  if (costFromResponse(body) > 0) return "nonzero_cost";
  if ((status === 402 || status === 403) && /limit|quota|credit/i.test(errorMessage(body))) return "key_limit";
  return null;
}

export function classifyOpenRouterError(status: number, body: unknown): string {
  const halt = haltReasonForResponse(status, body);
  if (halt) return halt;
  if (status === 429) return "rate_limited";
  if (status === 404) return "model_not_found";
  if (status === 402 || status === 403) return "payment_or_forbidden";
  if (status === 0) return "network";
  if (status >= 500) return "server_error";
  if (status >= 400) return "request_error";
  return "unknown";
}

export type VerifyCaps = {
  runCapCalls: number;
  dailyCapCalls: number;
  maxItemsPerRun: number;
};

export function effectiveDailyCapCalls(configuredCap: number, totalCredits: number | null): number {
  const base = Math.max(0, Math.floor(configuredCap));
  if (totalCredits !== null && totalCredits < 10) return Math.min(base, 25);
  return base;
}

export function assertWithinCallCaps(input: {
  runCalls: number;
  dailyCalls: number;
  runCapCalls: number;
  dailyCapCalls: number;
}): void {
  if (input.runCalls >= input.runCapCalls) throw new Error("run_call_cap");
  if (input.dailyCalls >= input.dailyCapCalls) throw new Error("daily_call_cap");
}

export async function callOpenRouter(input: {
  apiKey: string;
  catalogModel: OpenRouterCatalogModel;
  messages: ChatMessage[];
  maxTokens?: number;
  json?: boolean;
  allowPaid?: boolean;
  breakers?: ModelCircuitBreakers;
  fetchImpl?: typeof fetch;
}): Promise<OpenRouterCallResult> {
  const started = Date.now();
  const model = input.catalogModel;
  const fail = (status: number, errorClass: string, haltReason: string | null = null, defer = false): OpenRouterCallResult => ({
    ok: false,
    status,
    text: "",
    cost_usd: 0,
    latency_ms: Date.now() - started,
    error_class: errorClass,
    halt_reason: haltReason,
    defer,
  });

  try {
    assertFreeModel(model, input.allowPaid === true);
  } catch (error) {
    return fail(0, error instanceof Error ? error.message : "paid_model_refused");
  }
  if (input.breakers?.isOpen(model.id)) return fail(0, "circuit_open");

  const body = buildChatBody({
    model: model.id,
    messages: input.messages,
    maxTokens: input.maxTokens ?? 1200,
    json: input.json === true,
  });

  await waitForOpenRouterSlot();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OPENROUTER_CALL_TIMEOUT_MS);
  let response: Response;
  try {
    response = await (input.fetchImpl ?? fetch)(OPENROUTER_CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.apiKey}`,
        "X-Title": "GH-verify",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timeout);
    input.breakers?.recordFailure(model.id);
    return fail(0, error instanceof Error && error.name === "AbortError" ? "timeout" : "network");
  }
  clearTimeout(timeout);

  const rawText = await response.text().catch(() => "");
  let parsed: unknown = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = null;
  }
  const cost = costFromResponse(parsed);
  const halt = haltReasonForResponse(response.status, parsed);
  const latency = Date.now() - started;
  if (halt) {
    input.breakers?.recordFailure(model.id);
    return {
      ok: false,
      status: response.status,
      text: "",
      cost_usd: cost,
      latency_ms: latency,
      error_class: halt,
      halt_reason: halt,
      defer: false,
    };
  }
  if (!response.ok) {
    input.breakers?.recordFailure(model.id);
    const cls = classifyOpenRouterError(response.status, parsed);
    return {
      ok: false,
      status: response.status,
      text: "",
      cost_usd: 0,
      latency_ms: latency,
      error_class: cls,
      halt_reason: null,
      defer: response.status === 429,
    };
  }

  input.breakers?.recordSuccess(model.id);
  const choice = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).choices : null;
  const first = Array.isArray(choice) && choice.length > 0 ? choice[0] : null;
  const message = first && typeof first === "object" ? (first as Record<string, unknown>).message : null;
  const content = message && typeof message === "object" ? (message as Record<string, unknown>).content : null;
  return {
    ok: true,
    status: response.status,
    text: typeof content === "string" ? content : "",
    cost_usd: cost,
    latency_ms: latency,
    error_class: null,
    halt_reason: null,
    defer: false,
  };
}
