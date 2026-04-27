export const HARD_MAX_CRAWL_PAGES = 50;
export const HARD_MAX_CRAWL_DEPTH = 3;

export type SeedLinkGroup = {
  label: string;
  hrefPattern: string;
  count: number;
  examples: string[];
};

export type SeedAnalysisResult = {
  seedUrl: string;
  title: string;
  summary: string;
  linkGroups: SeedLinkGroup[];
  suggestedQuestions: string[];
  suggestedTargets: Array<{
    label: string;
    hrefPattern: string;
    reason: string;
  }>;
};

export type CrawlPlan = {
  seedUrl: string;
  goal: string;
  sameDomainOnly: boolean;
  includePatterns: string[];
  excludePatterns: string[];
  maxPages: number;
  maxDepth: number;
  outputFormat: "table" | "json";
  rowFields: string[];
};

export type CrawlPageRecord = {
  url: string;
  title: string;
  summary: string;
  depth: number;
  parentUrl?: string;
};

export type CrawlRow = Record<string, string>;

export type CrawlExport = {
  format: "table" | "json";
  content: string;
  columns?: string[];
  rows?: CrawlRow[];
};

export type CrawlRunResult = {
  plan: CrawlPlan;
  pages: CrawlPageRecord[];
  rows: CrawlRow[];
  export: CrawlExport;
  stats: {
    visited: number;
    skipped: number;
    errors: number;
  };
  errors: Array<{
    url: string;
    message: string;
  }>;
};
