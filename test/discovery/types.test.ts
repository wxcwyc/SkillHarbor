import { describe, expect, test } from "vitest";

import type {
  DiscoveryCard,
  DiscoveryItemDetail
} from "../../src/discovery/types";

describe("discovery view models", () => {
  test("supports a shared card shape for github repositories", () => {
    const card: DiscoveryCard = {
      id: "github:vercel/next.js",
      kind: "project",
      source: "github",
      title: "vercel/next.js",
      url: "https://github.com/vercel/next.js",
      summary: "React full-stack framework.",
      recommendationReason: "High-signal GitHub project.",
      meta: ["Stars 100k", "TypeScript"],
      metrics: {
        stars: 100000
      }
    };

    expect(card.kind).toBe("project");
    expect(card.metrics.stars).toBe(100000);
  });

  test("supports a shared card shape for videos", () => {
    const card: DiscoveryCard = {
      id: "youtube:dQw4w9WgXcQ",
      kind: "video",
      source: "youtube",
      title: "How to use Codex well",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      summary: "A practical Codex workflow video.",
      recommendationReason: "Useful for fast onboarding.",
      meta: ["YouTube", "10 min"],
      metrics: {
        views: 42000
      }
    };

    expect(card.kind).toBe("video");
    expect(card.metrics.views).toBe(42000);
  });

  test("supports a shared item detail shape with install and usage guidance", () => {
    const detail: DiscoveryItemDetail = {
      id: "github:microsoft/typescript",
      kind: "skill",
      source: "github",
      title: "TypeScript Skill",
      url: "https://github.com/microsoft/typescript",
      valueProposition: "用类型系统更早发现问题，减少大型项目的回归成本。",
      projectIdeas: ["前端工程标准化", "Node.js 服务端类型治理"],
      reasonsToWatch: [
        "团队一大，类型系统往往比口头约定更能兜底。",
        "它能把不少低级回归提前拦在编码阶段。",
        "如果你要做工程标准化，这类基础设施值得优先看。"
      ],
      bestFor: ["正在维护中大型 JavaScript 项目的工程团队"],
      quickStart: ["pnpm add typescript", "npx tsc --init"],
      evidence: ["TypeScript is a language for application-scale JavaScript."],
      sourceDescription: "TypeScript is a language for application-scale JavaScript.",
      metrics: {
        stars: 99000
      }
    };

    expect(detail.quickStart[0]).toContain("pnpm add");
    expect(detail.projectIdeas).toHaveLength(2);
  });
});
