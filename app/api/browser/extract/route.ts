import { NextResponse } from "next/server";

import { executeCrawlPlan } from "../../../../src/browser/crawl";
import type { CrawlPlan } from "../../../../src/browser/crawl-types";
import { extractPublicPageWithLightpanda } from "../../../../src/browser/lightpanda-client";

export const runtime = "nodejs";

function normalizeUrl(value: unknown) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeRowFields(value: unknown) {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : null;
}

function normalizeCrawlPlan(value: unknown): CrawlPlan | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  const seedUrl = normalizeUrl(candidate.seedUrl);
  const goal = typeof candidate.goal === "string" ? candidate.goal.trim() : "";
  const includePatterns =
    Array.isArray(candidate.includePatterns) && candidate.includePatterns.every((item) => typeof item === "string")
      ? candidate.includePatterns
      : null;
  const excludePatterns =
    Array.isArray(candidate.excludePatterns) && candidate.excludePatterns.every((item) => typeof item === "string")
      ? candidate.excludePatterns
      : null;
  const rowFields = normalizeRowFields(candidate.rowFields);
  const maxPages = typeof candidate.maxPages === "number" ? candidate.maxPages : null;
  const maxDepth = typeof candidate.maxDepth === "number" ? candidate.maxDepth : null;
  const outputFormat = candidate.outputFormat === "table" || candidate.outputFormat === "json" ? candidate.outputFormat : null;
  const sameDomainOnly = typeof candidate.sameDomainOnly === "boolean" ? candidate.sameDomainOnly : null;

  if (
    !seedUrl ||
    !goal ||
    !includePatterns ||
    !excludePatterns ||
    !rowFields ||
    !maxPages ||
    maxPages < 1 ||
    maxDepth === null ||
    maxDepth < 0 ||
    !outputFormat ||
    sameDomainOnly === null
  ) {
    return null;
  }

  return {
    seedUrl,
    goal,
    sameDomainOnly,
    includePatterns,
    excludePatterns,
    maxPages,
    maxDepth,
    outputFormat,
    rowFields
  };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      url?: unknown;
      crawlPlan?: unknown;
    };
    const crawlPlan = normalizeCrawlPlan(body.crawlPlan);

    if (body.crawlPlan !== undefined) {
      if (!crawlPlan) {
        return NextResponse.json({ error: "Valid crawlPlan payload is required" }, { status: 400 });
      }

      const result = await executeCrawlPlan(crawlPlan, {
        extractPage: (url) => extractPublicPageWithLightpanda(url)
      });
      return NextResponse.json(result);
    }

    const url = normalizeUrl(body.url);

    if (!url) {
      return NextResponse.json({ error: "Valid http(s) url is required" }, { status: 400 });
    }

    const result = await extractPublicPageWithLightpanda(url);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Unknown browser extract failure"
      },
      { status: 500 }
    );
  }
}
