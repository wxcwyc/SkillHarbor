export type DiscoveryKind = "skill" | "project" | "video" | "page";

export type DiscoverySource = "github" | "youtube" | "browser";

export type DiscoveryMetrics = Record<string, number | string>;

export type DiscoveryCard = {
  id: string;
  kind: DiscoveryKind;
  source: DiscoverySource;
  title: string;
  url: string;
  summary: string;
  recommendationReason: string;
  meta: string[];
  metrics: DiscoveryMetrics;
};

export type DiscoveryItemDetail = {
  id: string;
  kind: DiscoveryKind;
  source: DiscoverySource;
  title: string;
  url: string;
  analysisSource?: "llm" | "fallback";
  analysisWarning?: string;
  valueProposition: string;
  projectIdeas: string[];
  reasonsToWatch: string[];
  bestFor: string[];
  quickStart: string[];
  evidence: string[];
  sourceDescription?: string;
  metrics: DiscoveryMetrics;
};
