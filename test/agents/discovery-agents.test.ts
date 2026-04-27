import { describe, expect, test } from "vitest";

import { runContentDiscovery } from "../../src/agents/content-discovery";
import { runGapDiscovery } from "../../src/agents/gap-discovery";
import { runGithubDiscovery } from "../../src/agents/github-discovery";

const input = {
  topic: "skill" as const,
  goal: "Find useful codex skills",
  querySeeds: ["codex skill", "agent workflow"],
  sourcePolicy: ["github", "awesome"],
  budget: {
    maxSearches: 3,
    maxCandidates: 5
  }
};

describe("discovery agents", () => {
  test("github discovery emits structured records", async () => {
    const result = await runGithubDiscovery(input);

    expect(result.agentType).toBe("github-discovery");
    expect(result.budget.maxSearches).toBe(3);
    expect(result.items[0]).toMatchObject({
      type: "skill",
      source: "github",
      title: expect.any(String),
      link: expect.stringContaining("https://"),
      recommendationReason: expect.any(String)
    });
  });

  test("content discovery emits structured records", () => {
    const result = runContentDiscovery({
      ...input,
      topic: "video",
      sourcePolicy: ["youtube"]
    });

    expect(result.agentType).toBe("content-discovery");
    expect(result.items[0]?.source).toBe("youtube");
  });

  test("gap discovery emits skill candidate records", () => {
    const result = runGapDiscovery(input);

    expect(result.agentType).toBe("gap-discovery");
    expect(result.items[0]).toMatchObject({
      type: "skill-candidate",
      source: "gap-analysis",
      recommendationReason: expect.any(String)
    });
  });
});
