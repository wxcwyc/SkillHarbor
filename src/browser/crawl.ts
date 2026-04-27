import type { BrowserExtractResult } from "./types";
import type {
  CrawlExport,
  CrawlPageRecord,
  CrawlPlan,
  CrawlRow,
  CrawlRunResult,
  SeedAnalysisResult,
  SeedLinkGroup
} from "./crawl-types";

function normalizeUrl(value: string) {
  const url = new URL(value);
  url.hash = "";
  return url.toString();
}

function getFirstPathSegment(value: string) {
  const pathname = new URL(value).pathname;
  const [firstSegment] = pathname.split("/").filter(Boolean);
  return firstSegment ? `/${firstSegment}` : "/";
}

function buildSeedLinkGroups(seedUrl: string, links: BrowserExtractResult["links"]) {
  const seedHost = new URL(seedUrl).host;
  const groups = new Map<string, SeedLinkGroup>();

  for (const link of links) {
    const normalizedHref = normalizeUrl(link.href);
    if (new URL(normalizedHref).host !== seedHost || normalizedHref === normalizeUrl(seedUrl)) {
      continue;
    }

    const hrefPattern = getFirstPathSegment(normalizedHref);
    const existing = groups.get(hrefPattern);
    if (existing) {
      existing.count += 1;
      if (existing.examples.length < 3 && !existing.examples.includes(normalizedHref)) {
        existing.examples.push(normalizedHref);
      }
      continue;
    }

    groups.set(hrefPattern, {
      label: hrefPattern === "/" ? "root" : hrefPattern.replace(/^\//, ""),
      hrefPattern,
      count: 1,
      examples: [normalizedHref]
    });
  }

  return Array.from(groups.values()).sort((left, right) => right.count - left.count);
}

export function analyzeSeedPage(page: BrowserExtractResult): SeedAnalysisResult {
  const linkGroups = buildSeedLinkGroups(page.finalUrl, page.links);
  const suggestedQuestions = [
    `我已经分析了入口页，当前发现的主要链接簇有：${
      linkGroups.slice(0, 3).map((group) => group.hrefPattern).join("、") || "暂无明显子链接簇"
    }。你要优先抓哪一类？`,
    "结果要输出成表格还是 JSON？",
    "最多抓多少页、抓几层？"
  ];

  return {
    seedUrl: page.finalUrl,
    title: page.title,
    summary: page.summary,
    linkGroups,
    suggestedQuestions,
    suggestedTargets: linkGroups.slice(0, 3).map((group) => ({
      label: group.label,
      hrefPattern: group.hrefPattern,
      reason: `该链接簇当前发现 ${group.count} 个候选链接，适合作为首轮 crawl 目标。`
    }))
  };
}

function shouldFollowUrl(url: string, plan: CrawlPlan) {
  const normalizedUrl = normalizeUrl(url);
  const parsed = new URL(normalizedUrl);
  const seedHost = new URL(plan.seedUrl).host;

  if (plan.sameDomainOnly && parsed.host !== seedHost) {
    return false;
  }

  if (plan.excludePatterns.some((pattern) => normalizedUrl.includes(pattern))) {
    return false;
  }

  if (plan.includePatterns.length === 0) {
    return true;
  }

  return plan.includePatterns.some((pattern) => normalizedUrl.includes(pattern));
}

function buildRow(page: CrawlPageRecord, extracted: BrowserExtractResult, rowFields: string[]) {
  const row: CrawlRow = {};

  for (const field of rowFields) {
    if (field === "url") {
      row[field] = page.url;
      continue;
    }

    if (field === "depth") {
      row[field] = String(page.depth);
      continue;
    }

    if (field === "title") {
      row[field] = page.title;
      continue;
    }

    if (field === "summary") {
      row[field] = page.summary;
      continue;
    }

    if (field === "content") {
      row[field] = extracted.content;
      continue;
    }

    row[field] = "";
  }

  return row;
}

function renderTable(rows: CrawlRow[], columns: string[]) {
  const header = `| ${columns.join(" | ")} |`;
  const separator = `| ${columns.map(() => "---").join(" | ")} |`;
  const body = rows.map((row) => `| ${columns.map((column) => row[column] ?? "").join(" | ")} |`);
  return [header, separator, ...body].join("\n");
}

function buildExport(plan: CrawlPlan, rows: CrawlRow[]): CrawlExport {
  if (plan.outputFormat === "json") {
    return {
      format: "json",
      content: JSON.stringify(rows, null, 2)
    };
  }

  return {
    format: "table",
    content: renderTable(rows, plan.rowFields),
    columns: plan.rowFields,
    rows
  };
}

export async function executeCrawlPlan(
  plan: CrawlPlan,
  deps: {
    extractPage: (url: string) => Promise<BrowserExtractResult>;
  }
): Promise<CrawlRunResult> {
  const queue: Array<{ url: string; depth: number; parentUrl?: string }> = [
    {
      url: normalizeUrl(plan.seedUrl),
      depth: 0
    }
  ];
  const seen = new Set<string>();
  const pages: CrawlPageRecord[] = [];
  const rows: CrawlRow[] = [];
  const errors: CrawlRunResult["errors"] = [];
  let skipped = 0;

  while (queue.length > 0 && pages.length < plan.maxPages) {
    const current = queue.shift();
    if (!current) {
      continue;
    }

    if (seen.has(current.url)) {
      skipped += 1;
      continue;
    }

    seen.add(current.url);

    try {
      const extracted = await deps.extractPage(current.url);
      const record: CrawlPageRecord = {
        url: normalizeUrl(extracted.finalUrl || current.url),
        title: extracted.title,
        summary: extracted.summary,
        depth: current.depth,
        parentUrl: current.parentUrl
      };

      pages.push(record);
      rows.push(buildRow(record, extracted, plan.rowFields));

      if (current.depth >= plan.maxDepth) {
        continue;
      }

      for (const link of extracted.links) {
        const candidateUrl = normalizeUrl(link.href);
        if (seen.has(candidateUrl) || !shouldFollowUrl(candidateUrl, plan)) {
          skipped += 1;
          continue;
        }

        queue.push({
          url: candidateUrl,
          depth: current.depth + 1,
          parentUrl: record.url
        });
      }
    } catch (error) {
      errors.push({
        url: current.url,
        message: error instanceof Error ? error.message : "Unknown crawl error"
      });
    }
  }

  return {
    plan,
    pages,
    rows,
    export: buildExport(plan, rows),
    stats: {
      visited: pages.length,
      skipped,
      errors: errors.length
    },
    errors
  };
}
