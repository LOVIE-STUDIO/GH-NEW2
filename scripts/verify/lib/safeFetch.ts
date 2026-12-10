import { lookup } from "node:dns/promises";

export const SAFE_FETCH_TIMEOUT_MS = 10_000;
export const SAFE_FETCH_MAX_BYTES = 1_500_000;
export const SAFE_FETCH_MAX_REDIRECTS = 3;
export const SAFE_FETCH_USER_AGENT = "GH-verify/1.0 (+https://digthepast.org)";

export type LookupAddress = { address: string; family: number };
export type LookupFn = (hostname: string) => Promise<LookupAddress[]>;

export type SafeFetchResult = {
  ok: boolean;
  status: number;
  url: string;
  finalUrl: string;
  contentType: string | null;
  text: string;
  error: string | null;
  deferMs: number | null;
};

const hostLastFetch = new Map<string, number>();

function defaultLookup(hostname: string): Promise<LookupAddress[]> {
  return lookup(hostname, { all: true }) as Promise<LookupAddress[]>;
}

function ipv4Parts(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((part) => Number(part));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

function inRange(parts: number[], base: number, bits: number): boolean {
  const value = ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  const network = base >>> 0;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (value & mask) === (network & mask);
}

export function isForbiddenIp(ip: string): boolean {
  const value = ip.trim().toLowerCase();
  const v4 = ipv4Parts(value);
  if (v4) {
    return (
      inRange(v4, 0x00000000, 8) ||
      inRange(v4, 0x0a000000, 8) ||
      inRange(v4, 0x64400000, 10) ||
      inRange(v4, 0x7f000000, 8) ||
      inRange(v4, 0xa9fe0000, 16) ||
      inRange(v4, 0xac100000, 12) ||
      inRange(v4, 0xc0a80000, 16) ||
      inRange(v4, 0xc6120000, 15) ||
      inRange(v4, 0xc0000200, 24) ||
      inRange(v4, 0xc6336400, 24) ||
      inRange(v4, 0xcb007100, 24) ||
      inRange(v4, 0xe0000000, 4) ||
      inRange(v4, 0xf0000000, 4)
    );
  }
  if (value.includes(".")) {
    const mapped = value.match(/(?:^|:)(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/u);
    if (mapped) return isForbiddenIp(mapped[1]);
  }
  return (
    value === "::" ||
    value === "::1" ||
    value.startsWith("0:0:0:0:0:0:0:1") ||
    value.startsWith("fc") ||
    value.startsWith("fd") ||
    value.startsWith("fe8") ||
    value.startsWith("fe9") ||
    value.startsWith("fea") ||
    value.startsWith("feb")
  );
}

export async function validateUrlSafety(rawUrl: string, lookupFn: LookupFn = defaultLookup): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("unsafe_url");
  }
  if (url.protocol !== "https:") throw new Error("unsafe_protocol");
  if (url.username || url.password) throw new Error("unsafe_credentials");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isForbiddenIp(host)) throw new Error("forbidden_ip");
  let addresses: LookupAddress[];
  try {
    addresses = await lookupFn(host);
  } catch {
    throw new Error("dns_resolution_failed");
  }
  if (!Array.isArray(addresses) || addresses.length === 0) throw new Error("dns_resolution_failed");
  if (addresses.some((row) => isForbiddenIp(row.address))) throw new Error("forbidden_ip");
  return url;
}

export function assertBodySize(byteLength: number): void {
  if (byteLength > SAFE_FETCH_MAX_BYTES) throw new Error("body_too_large");
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'");
}

export function stripToText(text: string): string {
  return decodeEntities(
    text
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, " ")
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/giu, " ")
      .replace(/<!--[\s\S]*?-->/gu, " ")
      .replace(/<[^>]+>/gu, " ")
  )
    .replace(/\s+/gu, " ")
    .trim();
}

function contentTypeAllowed(contentType: string | null): boolean {
  if (!contentType) return false;
  const base = contentType.split(";")[0].trim().toLowerCase();
  return base === "text/html" || base === "text/plain" || base === "application/json";
}

function retryAfterMs(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return null;
}

async function paceHost(hostname: string): Promise<void> {
  const now = Date.now();
  const last = hostLastFetch.get(hostname) ?? 0;
  const wait = Math.max(0, 1000 - (now - last));
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  hostLastFetch.set(hostname, Date.now());
}

export function resetSafeFetchRateLimits(): void {
  hostLastFetch.clear();
}

async function readLimitedText(response: Response): Promise<string> {
  const length = Number(response.headers.get("content-length") ?? 0);
  if (Number.isFinite(length) && length > SAFE_FETCH_MAX_BYTES) throw new Error("body_too_large");
  if (!response.body) {
    const buf = await response.arrayBuffer();
    assertBodySize(buf.byteLength);
    return new TextDecoder().decode(buf);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > SAFE_FETCH_MAX_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new Error("body_too_large");
      }
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

export async function safeFetch(
  inputUrl: string,
  options: {
    lookupFn?: LookupFn;
    timeoutMs?: number;
    headers?: Record<string, string>;
  } = {},
): Promise<SafeFetchResult> {
  let current = inputUrl;
  let redirects = 0;
  for (;;) {
    let validated: URL;
    try {
      validated = await validateUrlSafety(current, options.lookupFn);
    } catch (error) {
      return {
        ok: false,
        status: 0,
        url: inputUrl,
        finalUrl: current,
        contentType: null,
        text: "",
        error: error instanceof Error ? error.message : "unsafe_url",
        deferMs: null,
      };
    }

    await paceHost(validated.hostname);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? SAFE_FETCH_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(validated.toString(), {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": SAFE_FETCH_USER_AGENT,
          Accept: "text/html,text/plain,application/json",
          ...(options.headers ?? {}),
        },
      });
    } catch (error) {
      clearTimeout(timeout);
      return {
        ok: false,
        status: 0,
        url: inputUrl,
        finalUrl: current,
        contentType: null,
        text: "",
        error: error instanceof Error && error.name === "AbortError" ? "timeout" : "request_failed",
        deferMs: null,
      };
    }
    clearTimeout(timeout);

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      redirects += 1;
      if (!location || redirects > SAFE_FETCH_MAX_REDIRECTS) {
        return {
          ok: false,
          status: response.status,
          url: inputUrl,
          finalUrl: current,
          contentType: response.headers.get("content-type"),
          text: "",
          error: "too_many_redirects",
          deferMs: null,
        };
      }
      current = new URL(location, validated).toString();
      continue;
    }

    const contentType = response.headers.get("content-type");
    if (!contentTypeAllowed(contentType)) {
      return {
        ok: false,
        status: response.status,
        url: inputUrl,
        finalUrl: current,
        contentType,
        text: "",
        error: "content_type_not_allowed",
        deferMs: retryAfterMs(response.headers.get("retry-after")),
      };
    }

    try {
      const raw = await readLimitedText(response);
      const isJson = (contentType ?? "").split(";")[0].trim().toLowerCase() === "application/json";
      return {
        ok: response.status >= 200 && response.status < 300,
        status: response.status,
        url: inputUrl,
        finalUrl: current,
        contentType,
        text: isJson ? raw.trim() : stripToText(raw),
        error: response.status >= 200 && response.status < 300 ? null : `http_${response.status}`,
        deferMs: retryAfterMs(response.headers.get("retry-after")),
      };
    } catch (error) {
      return {
        ok: false,
        status: response.status,
        url: inputUrl,
        finalUrl: current,
        contentType,
        text: "",
        error: error instanceof Error ? error.message : "body_read_failed",
        deferMs: retryAfterMs(response.headers.get("retry-after")),
      };
    }
  }
}
