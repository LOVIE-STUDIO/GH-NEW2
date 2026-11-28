import type { FactCheckVerdict } from "./eventReliability";

export const VERIFY_PROTOCOL = "verify-v1-auto";

export type VerifyClaim = {
  ref: string;
  title: string;
  year: number;
  place: string | null;
  lat: number | null;
  lon: number | null;
  description: string | null;
};

export type VerifyResult = {
  ref: string;
  verdict: FactCheckVerdict;
  title_ok: boolean | null;
  year_ok: boolean | null;
  place_ok: boolean | null;
  reliability: number;
  needs_recheck: boolean;
  n_sources: number;
  independent_families: number;
  sources: {
    url: string;
    domain: string;
    family: string;
    quote: string;
    proof: { found: boolean; year: boolean; place: boolean };
  }[];
  corrected: { year?: number; title?: string; place?: string } | null;
  models: {
    role: "A" | "B" | "C";
    model: string;
    verdict: string;
    cost_usd: number;
    latency_ms: number;
    error_class: string | null;
  }[];
  cost_usd: number;
  calls: number;
};
