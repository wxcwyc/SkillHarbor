import {
  HARD_MAX_CRAWL_DEPTH,
  HARD_MAX_CRAWL_PAGES,
  type CrawlPlan,
  type SeedAnalysisResult
} from "../browser/crawl-types";

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function parseLimit(message: string, pattern: RegExp, fallback: number) {
  const matched = message.match(pattern)?.[1];
  const parsed = matched ? Number.parseInt(matched, 10) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function buildSeedCrawlQuestions(analysis: SeedAnalysisResult) {
  const topGroups = analysis.linkGroups
    .slice(0, 3)
    .map((group) => group.hrefPattern)
    .join("、");

  return [
    `我在入口页里发现的主要链接簇是 ${topGroups || "当前页下的子链接"}，你要优先抓哪一类？`,
    "结果要输出成表格还是 JSON？",
    "最多抓多少页、抓几层？"
  ];
}

export function buildCrawlPlanFromAnswers(
  analysis: SeedAnalysisResult,
  userMessage: string
): CrawlPlan {
  const normalizedMessage = userMessage.toLowerCase();
  const outputFormat = normalizedMessage.includes("json") ? "json" : "table";
  const requestedPages = parseLimit(userMessage, /最多\s*(\d+)\s*页/u, 10);
  const requestedDepth = parseLimit(userMessage, /(?:深度|抓)\s*(\d+)\s*层?/u, 1);
  const includePatterns = analysis.linkGroups
    .filter(
      (group) =>
        normalizedMessage.includes(group.label.toLowerCase()) ||
        normalizedMessage.includes(group.hrefPattern.toLowerCase())
    )
    .map((group) => group.hrefPattern);

  return {
    seedUrl: analysis.seedUrl,
    goal: userMessage.trim() || "抓取入口页下的公开子页面",
    sameDomainOnly: true,
    includePatterns:
      includePatterns.length > 0 ? includePatterns : analysis.suggestedTargets[0]?.hrefPattern ? [analysis.suggestedTargets[0].hrefPattern] : [],
    excludePatterns: [],
    maxPages: clamp(requestedPages, 1, HARD_MAX_CRAWL_PAGES),
    maxDepth: clamp(requestedDepth, 0, HARD_MAX_CRAWL_DEPTH),
    outputFormat,
    rowFields: outputFormat === "json" ? ["title", "url", "summary", "content"] : ["title", "url", "summary"]
  };
}
