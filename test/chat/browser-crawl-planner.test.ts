import { describe, expect, test } from "vitest";

import {
  buildCrawlPlanFromAnswers,
  buildSeedCrawlQuestions
} from "../../src/chat/browser-crawl-planner";
import type { SeedAnalysisResult } from "../../src/browser/crawl-types";

const analysis: SeedAnalysisResult = {
  seedUrl: "https://example.com/start",
  title: "Docs Home",
  summary: "Seed page",
  linkGroups: [
    {
      label: "docs",
      hrefPattern: "/docs",
      count: 8,
      examples: ["https://example.com/docs/a", "https://example.com/docs/b"]
    },
    {
      label: "blog",
      hrefPattern: "/blog",
      count: 3,
      examples: ["https://example.com/blog/1"]
    }
  ],
  suggestedQuestions: ["你要抓哪些子页面？", "输出成表格还是 JSON？", "最多抓多少页？"],
  suggestedTargets: [
    {
      label: "docs",
      hrefPattern: "/docs",
      reason: "该链接簇数量最多，适合作为第一版 crawl 范围。"
    }
  ]
};

describe("buildSeedCrawlQuestions", () => {
  test("surfaces focused follow-up questions from seed analysis", () => {
    const questions = buildSeedCrawlQuestions(analysis);

    expect(questions).toHaveLength(3);
    expect(questions[0]).toContain("/docs");
    expect(questions[1]).toContain("表格");
  });
});

describe("buildCrawlPlanFromAnswers", () => {
  test("builds a bounded plan from user answers", () => {
    const plan = buildCrawlPlanFromAnswers(analysis, "抓 docs 页面，表格输出，最多 12 页，深度 2");

    expect(plan.includePatterns).toEqual(["/docs"]);
    expect(plan.outputFormat).toBe("table");
    expect(plan.maxPages).toBe(12);
    expect(plan.maxDepth).toBe(2);
    expect(plan.rowFields).toEqual(["title", "url", "summary"]);
  });

  test("clamps unsafe limits to hard caps", () => {
    const plan = buildCrawlPlanFromAnswers(analysis, "全部抓取，输出 json，最多 999 页，深度 9");

    expect(plan.outputFormat).toBe("json");
    expect(plan.maxPages).toBe(50);
    expect(plan.maxDepth).toBe(3);
  });
});
