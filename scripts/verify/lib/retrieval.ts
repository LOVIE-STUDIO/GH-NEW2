import type { VerifyClaim } from "../../../src/core/verifyTypes";
import type { VerifyEvidenceSource } from "../../../src/core/quoteProof";
import { safeFetch } from "./safeFetch";

export type RetrievalHit = {
  url: string;
  title: string;
  text: string;
};

export type RetrievalAdapter = {
  name: string;
  search: (claim: VerifyClaim) => Promise<RetrievalHit[]>;
};

export type AdapterRunStatus = {
  adapter: string;
  ok: boolean;
  status: number;
  latency_ms: number;
  hit_count: number;
  domains: string[];
  error: string | null;
};

export type RetrievalBundle = {
  sources: VerifyEvidenceSource[];
  adapters: AdapterRunStatus[];
};

const WIKIMEDIA_FAMILY_HOSTS = new Set(["wikipedia.org", "wikidata.org", "wikimedia.org", "dbpedia.org"]);
const PROHIBITED_DOMAIN_PARTS = [
  "guess-history.com",
  "digthepast.org",
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "x.com",
  "twitter.com",
  "reddit.com",
  "quora.com",
  "stackexchange.com",
  "stackoverflow.com",
  "perplexity.ai",
  "openai.com",
  "chatgpt.com",
];

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./u, "").toLowerCase();
  } catch {
    return "";
  }
}

export function registrableDomain(hostname: string): string {
  const host = hostname.replace(/^www\./u, "").toLowerCase();
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join(".");
  const secondLevelPublicSuffixes = new Set([
    "ac.uk",
    "co.uk",
    "gov.uk",
    "org.uk",
    "com.au",
    "net.au",
    "org.au",
    "co.za",
    "org.za",
    "co.jp",
    "or.jp",
    "com.br",
    "com.cn",
    "com.mx",
    "co.in",
  ]);
  const suffixTwo = parts.slice(-2).join(".");
  if (secondLevelPublicSuffixes.has(suffixTwo) && parts.length >= 3) return parts.slice(-3).join(".");
  return lastTwo;
}

export function familyForUrl(url: string): string {
  const domain = registrableDomain(domainOf(url));
  return WIKIMEDIA_FAMILY_HOSTS.has(domain) ? "wikimedia" : domain;
}

function prohibited(url: string): boolean {
  const domain = domainOf(url);
  return PROHIBITED_DOMAIN_PARTS.some((part) => domain === part || domain.endsWith(`.${part}`));
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim() : "";
}

export function bestWindow(text: string, claim: VerifyClaim, maxChars = 3500): string {
  const compact = text.replace(/\s+/gu, " ").trim();
  if (compact.length <= maxChars) return compact;
  const lower = compact.toLowerCase();
  const needles = [
    String(Math.abs(claim.year)),
    ...claim.title.toLowerCase().split(/\s+/u).filter((word) => word.length >= 5),
    ...(claim.place ?? "").toLowerCase().split(/[,;\s]+/u).filter((word) => word.length >= 4),
  ];
  let position = -1;
  for (const needle of needles) {
    position = lower.indexOf(needle);
    if (position >= 0) break;
  }
  if (position < 0) return compact.slice(0, maxChars);
  const half = Math.floor(maxChars / 2);
  const start = Math.max(0, position - half);
  return compact.slice(start, start + maxChars).trim();
}

function wikidataTimeYear(value: unknown): number | null {
  if (!value || typeof value !== "object") return null;
  const time = (value as { time?: unknown }).time;
  if (typeof time !== "string") return null;
  const match = /^([+-])(\d+)-/u.exec(time);
  if (!match) return null;
  const magnitude = Number(match[2]);
  if (!Number.isFinite(magnitude)) return null;
  return match[1] === "-" ? -magnitude : magnitude;
}

function wikidataFacts(entity: unknown): string {
  if (!entity || typeof entity !== "object") return "";
  const claims = (entity as { claims?: unknown }).claims;
  if (!claims || typeof claims !== "object") return "";
  const rows = claims as Record<string, unknown>;
  const years: number[] = [];
  for (const prop of ["P585", "P580", "P571"]) {
    for (const claimRow of asArray(rows[prop])) {
      const mainsnak = (claimRow as { mainsnak?: unknown }).mainsnak;
      const datavalue = mainsnak && typeof mainsnak === "object" ? (mainsnak as { datavalue?: unknown }).datavalue : null;
      const value = datavalue && typeof datavalue === "object" ? (datavalue as { value?: unknown }).value : null;
      const year = wikidataTimeYear(value);
      if (year !== null) years.push(year);
    }
  }
  const coordinates: string[] = [];
  for (const claimRow of asArray(rows.P625)) {
    const mainsnak = (claimRow as { mainsnak?: unknown }).mainsnak;
    const datavalue = mainsnak && typeof mainsnak === "object" ? (mainsnak as { datavalue?: unknown }).datavalue : null;
    const value = datavalue && typeof datavalue === "object" ? (datavalue as { value?: unknown }).value : null;
    if (value && typeof value === "object") {
      const lat = (value as { latitude?: unknown }).latitude;
      const lon = (value as { longitude?: unknown }).longitude;
      if (typeof lat === "number" && typeof lon === "number") coordinates.push(`${lat}, ${lon}`);
    }
  }
  const bits: string[] = [];
  if (years.length > 0) bits.push(`Wikidata year statements: ${[...new Set(years)].join(", ")}.`);
  if (coordinates.length > 0) bits.push(`Wikidata coordinate statements: ${coordinates[0]}.`);
  return bits.join(" ");
}

async function wikipediaSearchInLanguage(claim: VerifyClaim, lang: string): Promise<RetrievalHit[]> {
  const queries = [`${claim.title} ${claim.year}`, claim.place ? `${claim.title} ${claim.place}` : null].filter(
    (value): value is string => typeof value === "string" && value.trim() !== "",
  );
  const pageIds: string[] = [];
  let lastStatus = 0;
  for (const query of queries) {
    const url = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=2&utf8=1&srsearch=${encodeURIComponent(query)}`;
    const result = await safeFetch(url);
    lastStatus = result.status || lastStatus;
    if (!result.ok) continue;
    const body = parseJson(result.text);
    const rows = asArray(body && typeof body === "object" ? (body as { query?: { search?: unknown } }).query?.search : []);
    for (const row of rows) {
      const pageid = (row as { pageid?: unknown }).pageid;
      if (typeof pageid === "number" && !pageIds.includes(String(pageid))) pageIds.push(String(pageid));
      if (pageIds.length >= 2) break;
    }
    if (pageIds.length >= 2) break;
  }
  if (pageIds.length === 0) return [];

  const extractUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts%7Cpageprops%7Cinfo&inprop=url&explaintext=1&format=json&redirects=1&pageids=${encodeURIComponent(pageIds.join("|"))}`;
  const extractResult = await safeFetch(extractUrl);
  if (!extractResult.ok) return [];
  const body = parseJson(extractResult.text);
  const pages = body && typeof body === "object" ? (body as { query?: { pages?: unknown } }).query?.pages : null;
  if (!pages || typeof pages !== "object") return [];
  const hits: RetrievalHit[] = [];
  for (const page of Object.values(pages as Record<string, unknown>)) {
    const row = page as {
      title?: unknown;
      extract?: unknown;
      fullurl?: unknown;
      pageprops?: { wikibase_item?: unknown };
    };
    const title = cleanText(row.title);
    const extract = cleanText(row.extract).slice(0, 6000);
    const url = typeof row.fullurl === "string" ? row.fullurl : "";
    if (!title || !extract || !url) continue;
    let facts = "";
    const qid = typeof row.pageprops?.wikibase_item === "string" ? row.pageprops.wikibase_item : "";
    if (qid) {
      const wd = await safeFetch(`https://www.wikidata.org/wiki/Special:EntityData/${encodeURIComponent(qid)}.json`);
      const wdBody = wd.ok ? parseJson(wd.text) : null;
      const entities = wdBody && typeof wdBody === "object" ? (wdBody as { entities?: unknown }).entities : null;
      const entity = entities && typeof entities === "object" ? (entities as Record<string, unknown>)[qid] : null;
      facts = wikidataFacts(entity);
    }
    hits.push({ url, title, text: `${extract}${facts ? ` ${facts}` : ""}` });
    if (hits.length >= 2) break;
  }
  void lastStatus;
  return hits;
}

export const wikimediaAdapter: RetrievalAdapter = {
  name: "wikimedia",
  async search(claim) {
    const english = await wikipediaSearchInLanguage(claim, "en");
    if (english.length > 0) return english;
    for (const lang of ["fr", "de", "es"]) {
      const rows = await wikipediaSearchInLanguage(claim, lang);
      if (rows.length > 0) return rows;
    }
    return [];
  },
};

type ArchiveDoc = {
  identifier?: unknown;
  title?: unknown;
  date?: unknown;
  description?: unknown;
};

function archiveTextCandidate(files: unknown, identifier: string): string | null {
  for (const file of asArray(files)) {
    const name = (file as { name?: unknown }).name;
    if (typeof name !== "string") continue;
    if (name.endsWith("_djvu.txt") || name === `${identifier}.txt`) return name;
  }
  for (const file of asArray(files)) {
    const name = (file as { name?: unknown }).name;
    if (typeof name === "string" && name.endsWith(".txt") && !name.includes("sqlite")) return name;
  }
  return null;
}

export const internetArchiveAdapter: RetrievalAdapter = {
  name: "internet_archive",
  async search(claim) {
    const query = `${claim.title} ${claim.year} ${claim.place ?? ""} AND mediatype:texts`;
    const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=date&fl%5B%5D=description&rows=5&output=json`;
    const search = await safeFetch(searchUrl);
    if (!search.ok) return [];
    const body = parseJson(search.text);
    const docs = asArray(body && typeof body === "object" ? (body as { response?: { docs?: unknown } }).response?.docs : []) as ArchiveDoc[];
    const hits: RetrievalHit[] = [];
    for (const doc of docs) {
      if (hits.length >= 2) break;
      const identifier = typeof doc.identifier === "string" ? doc.identifier : "";
      if (!identifier) continue;
      const title = cleanText(doc.title) || identifier;
      const metadataUrl = `https://archive.org/metadata/${encodeURIComponent(identifier)}`;
      const metadata = await safeFetch(metadataUrl);
      if (!metadata.ok) continue;
      const metadataBody = parseJson(metadata.text);
      const files = metadataBody && typeof metadataBody === "object" ? (metadataBody as { files?: unknown }).files : [];
      const fileName = archiveTextCandidate(files, identifier);
      let text = "";
      let url = `https://archive.org/details/${encodeURIComponent(identifier)}`;
      if (fileName) {
        const downloadUrl = `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(fileName)}`;
        const download = await safeFetch(downloadUrl, { headers: { Range: "bytes=0-1400000" } });
        if (download.ok && download.text.length > 500) {
          text = download.text;
          url = downloadUrl;
        }
      }
      if (!text) {
        const description = Array.isArray(doc.description) ? cleanText(doc.description[0]) : cleanText(doc.description);
        const date = cleanText(doc.date);
        text = `${title}. ${date ? `Archive metadata date: ${date}.` : ""} ${description}`.trim();
      }
      if (text.length > 80) hits.push({ url, title, text });
    }
    return hits;
  },
};

function reconstructOpenAlexAbstract(index: unknown): string {
  if (!index || typeof index !== "object" || Array.isArray(index)) return "";
  const positions: Array<[number, string]> = [];
  for (const [word, places] of Object.entries(index as Record<string, unknown>)) {
    for (const place of asArray(places)) {
      if (typeof place === "number") positions.push([place, word]);
    }
  }
  return positions.sort((a, b) => a[0] - b[0]).map((row) => row[1]).join(" ");
}

function openAlexWorkText(work: Record<string, unknown>): string {
  const title = cleanText(work.title ?? work.display_name);
  const abstract = reconstructOpenAlexAbstract(work.abstract_inverted_index);
  const year = typeof work.publication_year === "number" ? `Publication year: ${work.publication_year}.` : "";
  const host = work.primary_location && typeof work.primary_location === "object"
    ? cleanText(((work.primary_location as Record<string, unknown>).source as Record<string, unknown> | null)?.display_name)
    : "";
  return [title, year, host ? `Host venue: ${host}.` : "", abstract].filter(Boolean).join(" ").trim();
}

export const openAlexAdapter: RetrievalAdapter = {
  name: "openalex",
  async search(claim) {
    const query = `${claim.title} ${claim.year} ${claim.place ?? ""}`;
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=5`;
    const result = await safeFetch(url);
    if (!result.ok) return [];
    const body = parseJson(result.text);
    const works = asArray(body && typeof body === "object" ? (body as { results?: unknown }).results : []);
    const hits: RetrievalHit[] = [];
    for (const row of works) {
      if (hits.length >= 2) break;
      if (!row || typeof row !== "object") continue;
      const work = row as Record<string, unknown>;
      const workId = typeof work.id === "string" ? work.id.split("/").pop() ?? "" : "";
      if (!workId) continue;
      const apiUrl = `https://api.openalex.org/works/${encodeURIComponent(workId)}`;
      const detail = await safeFetch(apiUrl);
      const detailBody = detail.ok ? parseJson(detail.text) : null;
      const detailWork = detailBody && typeof detailBody === "object" ? (detailBody as Record<string, unknown>) : work;
      const text = openAlexWorkText(detailWork);
      const title = cleanText(detailWork.title ?? detailWork.display_name) || "OpenAlex work";
      if (text.length > 80) hits.push({ url: apiUrl, title, text });
    }
    return hits;
  },
};

export const RETRIEVAL_ADAPTERS: readonly RetrievalAdapter[] = [wikimediaAdapter, internetArchiveAdapter, openAlexAdapter];

async function runAdapter(adapter: RetrievalAdapter, claim: VerifyClaim): Promise<{ status: AdapterRunStatus; hits: RetrievalHit[] }> {
  const started = Date.now();
  try {
    const hits = await adapter.search(claim);
    const usable = hits.filter((hit) => hit.url.startsWith("https://") && !prohibited(hit.url) && hit.text.trim().length > 0);
    return {
      status: {
        adapter: adapter.name,
        ok: true,
        status: 200,
        latency_ms: Date.now() - started,
        hit_count: usable.length,
        domains: [...new Set(usable.map((hit) => domainOf(hit.url)).filter(Boolean))],
        error: null,
      },
      hits: usable,
    };
  } catch (error) {
    return {
      status: {
        adapter: adapter.name,
        ok: false,
        status: 0,
        latency_ms: Date.now() - started,
        hit_count: 0,
        domains: [],
        error: error instanceof Error ? error.message.slice(0, 80) : "adapter_error",
      },
      hits: [],
    };
  }
}

export async function retrieveEvidence(claim: VerifyClaim, adapters: readonly RetrievalAdapter[] = RETRIEVAL_ADAPTERS): Promise<RetrievalBundle> {
  const statuses: AdapterRunStatus[] = [];
  const allHits: RetrievalHit[] = [];
  for (const adapter of adapters) {
    const run = await runAdapter(adapter, claim);
    statuses.push(run.status);
    allHits.push(...run.hits.slice(0, 2));
  }
  const sources: VerifyEvidenceSource[] = [];
  const seenUrls = new Set<string>();
  for (const hit of allHits) {
    if (sources.length >= 6) break;
    if (seenUrls.has(hit.url)) continue;
    seenUrls.add(hit.url);
    const domain = registrableDomain(domainOf(hit.url));
    sources.push({
      id: `S${sources.length + 1}`,
      url: hit.url,
      domain,
      family: familyForUrl(hit.url),
      text: bestWindow(hit.text, claim, 3500),
      lang: "en",
    });
  }
  return { sources, adapters: statuses };
}
